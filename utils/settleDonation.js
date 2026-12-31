// utils/settleDonation.js
// Proses setelah pembayaran sukses. Isinya dipindah dari handleWebhook Midtrans.
const mongoose = require('mongoose');
const Ably = require('ably');
const { Donation, User, OverlaySetting, Poll } = require('../models');
const { donationQueue } = require('./donationQueue');
const { sendDonationToDiscord } = require('./discordWebhook');
const subathonCtrl = require('../controllers/subathonController');
const wheelCtrl = require('../controllers/wheelController');

const ably = new Ably.Rest(process.env.ABLY_API_KEY);

const getDisplayDuration = (amount, overlaySetting) => {
  const tiers = overlaySetting?.durationTiers || [];
  if (tiers.length > 0) {
    const sorted = [...tiers].sort((a, b) => b.minAmount - a.minAmount);
    for (const tier of sorted) {
      if (amount >= tier.minAmount && (tier.maxAmount === null || amount <= tier.maxAmount)) {
        return tier.duration * 1000;
      }
    }
  }
  const base = overlaySetting?.baseDuration || 8;
  return base * 1000;
};

// Return true kalau donasi baru saja dilunasi, false kalau sudah pernah diproses.
module.exports = async function settleDonation(req, orderId, paymentType) {
  const session = await mongoose.startSession();
  session.startTransaction();
  let committed = false;

  try {
    const dataDonasi = await Donation.findOneAndUpdate(
      { externalId: orderId, status: { $in: ['PENDING', 'EXPIRED'] } },
      { $set: { status: 'PAID', paymentType } },
      { new: true, session }
    ).populate('userId');

    const streamer = dataDonasi?.userId;
    if (!streamer) {
      await session.commitTransaction();
      committed = true;
      return false;
    }

        const nominalInput    = parseFloat(dataDonasi.amount);
        const streamerReceive = parseFloat(dataDonasi.streamerReceive || dataDonasi.amount);
  
        console.log(`[FEE WEBHOOK] Nominal Input: Rp${nominalInput} | Streamer Terima: Rp${streamerReceive}`);
  
        const HOLD_DAYS = 3;
        const availableAt = new Date(Date.now() + HOLD_DAYS * 24 * 60 * 60 * 1000);
  
        const milestones = ['10k', '50k', '100k', '500k', '1jt'];
        const milestoneUpdates = {};
        for (const milestone of milestones) {
          const milestoneAmount = parseInt(milestone.replace('k', '000').replace('jt', '000000'));
          if (nominalInput >= milestoneAmount) {
            milestoneUpdates[`donationMilestones.${milestone}`] = true;
          }
        }
  
        await Donation.findByIdAndUpdate(
          dataDonasi._id,
          { $set: { availableAt, isAvailable: false, streamerReceive } },
          { session }
        );
  
        await User.findByIdAndUpdate(
          streamer._id,
          {
            $inc: { walletBalance: streamerReceive, totalDonations: nominalInput, totalDonationCount: 1 },
            $set: milestoneUpdates,
          },
          { session }
        );
  
        console.log(`[Webhook] Wallet @${streamer.username} +Rp${streamerReceive}`);
  
        await session.commitTransaction();
        committed = true;

        const discordTask = sendDonationToDiscord(dataDonasi);
  
        // ==================== KIRIM NOTIFIKASI (dulu Socket.io, sekarang Ably) ====================
        if (streamer?.overlayToken) {
          const overlaySetting = await OverlaySetting.findOne({ userId: streamer._id });
          const soundUrl = overlaySetting?.getSoundForAmount
            ? overlaySetting.getSoundForAmount(nominalInput)
            : (overlaySetting?.soundUrl || null);
  
          const basePayload = {
            donorName:    dataDonasi.donorName,
            amount:       nominalInput,
            message:      dataDonasi.message || '',
            receivedAt:   new Date().toISOString(),
            soundUrl:     dataDonasi.soundUrl || soundUrl,
            donationItem: dataDonasi.donationItem || null,
            donorGifChoice: dataDonasi.donorGifChoice || null,
          };
  
          const displayDuration = getDisplayDuration(nominalInput, overlaySetting);
  
          // donationQueue.enqueue sekarang otomatis menentukan channel & event yang tepat
          // (new-donation / new-song-request / new-voice-donation / new-media-donation)
          // berdasarkan isi payload — lihat _resolveTarget di donationQueue.js
          if (dataDonasi.songData?.videoId) {
            const songDuration = (dataDonasi.songData.duration || 180) * 1000;

            await donationQueue.enqueue(streamer.overlayToken, {
              ...basePayload, // donorName, amount, message, receivedAt
              orderId: dataDonasi.externalId, // cegah alert dobel
              songData: {
                videoId:    dataDonasi.songData.videoId,
                title:      dataDonasi.songData.title      || 'Untitled',
                artist:     dataDonasi.songData.artist     || 'Unknown Artist',
                artworkUrl: dataDonasi.songData.artworkUrl || '',
                duration:   dataDonasi.songData.duration   || 0,
              },
              isSongRequest: true,
            }, songDuration);
          } else if (dataDonasi.voiceUrl && !dataDonasi.mediaUrl) {
            await donationQueue.enqueue(streamer.overlayToken, {
              ...basePayload,
              voiceUrl: dataDonasi.voiceUrl,
            }, displayDuration);
          } else if (dataDonasi.mediaUrl && dataDonasi.isMediaShare) {
            await donationQueue.enqueue(streamer.overlayToken, {
              ...basePayload,
              mediaUrl: dataDonasi.mediaUrl,
              mediaType: dataDonasi.mediaType || 'image',
              startTime: dataDonasi.startTime || 0,
              isMediaShare: true,
              videoBlocked: dataDonasi.videoBlocked || false,
              blockReason: dataDonasi.blockReason || null,
            }, displayDuration);
          } else {
            await donationQueue.enqueue(streamer.overlayToken, basePayload, displayDuration);
          }
        }
  
        // ==================== POLL VOTE (dulu io.to(...).emit, sekarang Ably) ====================
        if (dataDonasi.pollVote?.pollId && dataDonasi.pollVote?.optionId) {
          try {
            const poll = await Poll.findOneAndUpdate(
              {
                _id: dataDonasi.pollVote.pollId,
                status: 'active',
                'options._id': dataDonasi.pollVote.optionId,
              },
              { $inc: { 'options.$.votes': 1 } }, // ganti ke dataDonasi.amount kalau suara dihitung per nominal
              { new: true }
            ).select('-voters').lean();

            if (poll && streamer?.overlayToken) {
              const channel = ably.channels.get(streamer.overlayToken);
              await channel.publish('poll-updated', poll);
            }
          } catch (pollErr) {
            console.error('[Webhook] Poll vote error:', pollErr.message);
          }
        }

  
        // ==================== SUBATHON (dulu io.to(...).emit, sekarang Ably) ====================
        try {
          const subathonResult = await subathonCtrl.handleDonationPaid(req, streamer._id, nominalInput);
          if (subathonResult && streamer?.overlayToken) {
            const channel = ably.channels.get(streamer.overlayToken);
            await channel.publish('subathon-updated', subathonResult.timer || subathonResult);
          }
        } catch (subErr) {
          console.error('[Webhook] Subathon error:', subErr.message);
        }

        try {
          await wheelCtrl.handleDonationPaid(req, streamer._id, nominalInput);
        } catch (wheelErr) {
          console.error('[Webhook] Wheel error:', wheelErr.message);
        }

        await discordTask;

    return true;
  } catch (err) {
    if (!committed) await session.abortTransaction().catch(() => {});
    throw err;
  } finally {
    session.endSession();
  }
};