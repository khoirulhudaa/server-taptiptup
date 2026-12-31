const Ably = require('ably');
const { User, OverlaySetting } = require('../models');
const { donationQueue } = require('../utils/donationQueue');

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

exports.sendInstantTestAlert = async (req, res) => {
  const {
    targetUsername,
    donorName = 'Test Donor',
    amount = 50000,
    message = 'Ini adalah test alert dari dashboard!',
    mediaUrl = null,
    mediaType = null,
    voiceUrl = null,
    donationItem = null
  } = req.body;

  if (!targetUsername) {
    return res.status(400).json({ message: 'targetUsername wajib diisi' });
  }

  try {
    const streamer = await User.findOne({ username: targetUsername }).lean();
    if (!streamer) {
      return res.status(404).json({ message: `Streamer @${targetUsername} tidak ditemukan` });
    }

    // if (String(streamer._id) !== String(req.user.id)) {
    //   const me = await User.findById(req.user.id).select('role').lean();
    //   if (me?.role !== 'superAdmin') {
    //     return res.status(403).json({ message: 'Tidak boleh mengirim test ke streamer lain' });
    //   }
    // }

    if (!streamer.overlayToken) {
      return res.status(400).json({ message: 'Streamer belum memiliki overlay token' });
    }

    const overlaySetting = await OverlaySetting.findOne({ userId: streamer._id });
    const displayDuration = getDisplayDuration(Number(amount), overlaySetting);
    const soundUrl = overlaySetting?.soundUrl || null;

    const payload = {
      donorName,
      amount: Number(amount),
      message,
      mediaUrl,
      mediaType,
      receivedAt: new Date().toISOString(),
      soundUrl,
      isTestAlert: true,
      isGhostAlert: true,
      voiceUrl,
      donationItem
    };

    const token = streamer.overlayToken;
    let channelUsed = token;

    if (voiceUrl) {
      // Voice donation → overlay suara (VoiceNoteOverlay) dengar di channel `${token}-voice`
      channelUsed = `${token}-voice`;
      await ably.channels.get(channelUsed).publish('new-voice-donation', payload);
    } else if (mediaUrl) {
      // Media share → overlay media (MediaShareOverlay) dengar di channel `${token}-mediashare`
      channelUsed = `${token}-mediashare`;
      await ably.channels.get(channelUsed).publish('new-media-donation', payload);
    } else {
      // Alert biasa → lewat antrian, sama seperti webhook: (token, payload, displayDuration)
      if (!donationQueue || typeof donationQueue.enqueue !== 'function') {
        return res.status(500).json({ message: 'Donation queue tidak tersedia' });
      }
      await donationQueue.enqueue(token, payload, displayDuration);
    }

    console.log(
      `[Instant Test Alert] Dikirim ke @${streamer.username} | Rp${amount} | channel: ${channelUsed}`
    );

    return res.json({
      success: true,
      message: `Test alert berhasil dikirim ke @${streamer.username}`,
      target: streamer.username,
      amount: Number(amount),
      channel: channelUsed,
      displayDuration: Math.round(displayDuration / 1000) + ' detik'
    });

  } catch (err) {
    console.error('[sendInstantTestAlert] Error:', err);
    res.status(500).json({ message: 'Terjadi kesalahan server', error: err.message });
  }
};