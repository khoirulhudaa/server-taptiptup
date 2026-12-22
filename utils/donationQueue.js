// utils/donationQueue.js — VERSI SERVERLESS (Ably, tanpa setTimeout server-side)
const mongoose = require('mongoose');
const Ably = require('ably');

const ably = new Ably.Rest(process.env.ABLY_API_KEY);

const queueItemSchema = new mongoose.Schema({
  overlayToken:    { type: String, required: true, index: true },
  payload:         { type: Object, required: true },
  displayDuration: { type: Number, default: 8000 },
  eventName:       { type: String, default: 'new-donation' }, // new-song-request, new-voice-donation, dll
  status:          { type: String, enum: ['PENDING', 'DONE'], default: 'PENDING' },
  enqueuedAt:      { type: Date, default: Date.now },
}, { timestamps: true });

queueItemSchema.index({ overlayToken: 1, status: 1, enqueuedAt: 1 });

// TTL: item lama otomatis terhapus MongoDB setelah 1 jam, tidak perlu cron cleanup manual lagi.
queueItemSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3600 });

const QueueItem = mongoose.model('QueueItem', queueItemSchema);

class DonationQueueManager {
  /**
   * Tentukan nama channel Ably & event berdasarkan jenis payload.
   * Menggantikan logika `io.to(token-suffix).emit(...)` yang lama.
   */
  _resolveTarget(overlayToken, payload) {
    if (payload.isSongRequest && payload.songData?.videoId) {
      return { channel: overlayToken, event: 'new-song-request' };
    }
    if (payload.voiceUrl && !payload.mediaUrl) {
      return { channel: `${overlayToken}-voice`, event: 'new-voice-donation' };
    }
    if (payload.mediaUrl && payload.isMediaShare) {
      return { channel: `${overlayToken}-mediashare`, event: 'new-media-donation' };
    }
    return { channel: overlayToken, event: 'new-donation' };
  }

  /**
   * Enqueue = simpan ke DB (untuk histori/recovery) + langsung publish ke Ably.
   * Tidak ada lagi antrian bertahap di server; client yang atur jeda tampil.
   */
  async enqueue(overlayToken, payload, displayDuration = 8000) {
    if (!overlayToken) return;

    const { channel: channelName, event } = this._resolveTarget(overlayToken, payload);

    try {
      const item = await QueueItem.create({
        overlayToken,
        payload,
        displayDuration,
        eventName: event,
        status: 'PENDING',
      });

      const channel = ably.channels.get(channelName);
      await channel.publish(event, { ...payload, displayDuration, _queueId: item._id });

      await QueueItem.findByIdAndUpdate(item._id, { $set: { status: 'DONE' } });

      console.log(`[Queue] ✅ Published "${payload.donorName}" ke channel "${channelName}" (${event})`);
    } catch (err) {
      console.error('[Queue] ❌ Gagal enqueue/publish:', err.message);
    }
  }

  /**
   * Dipanggil dari endpoint REST saat overlay OBS baru buka/reconnect,
   * menggantikan logika 'join-room' Socket.io yang lama.
   *
   * PENTING: filter berdasarkan eventNames yang diminta. Karena sekarang ada
   * 4 halaman overlay terpisah (alert, mediashare, voice, song) yang menggunakan
   * base token yang SAMA, kalau tidak difilter per event, halaman yang paling
   * duluan fetch akan menandai SEMUA item jadi DONE — termasuk milik overlay lain
   * yang belum sempat mengambilnya.
   */
  async getPending(overlayToken, eventNames = []) {
    const query = { overlayToken, status: 'PENDING' };
    if (eventNames.length > 0) {
      query.eventName = { $in: eventNames };
    }

    const items = await QueueItem.find(query).sort({ enqueuedAt: 1 }).lean();

    if (items.length > 0) {
      await QueueItem.updateMany(
        { _id: { $in: items.map(i => i._id) } },
        { $set: { status: 'DONE' } }
      );
    }

    return items.map(i => ({ event: i.eventName, data: { ...i.payload, displayDuration: i.displayDuration } }));
  }
}

const donationQueue = new DonationQueueManager();

module.exports = { donationQueue, QueueItem };