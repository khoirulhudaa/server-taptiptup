// // utils/donationQueue.js
// const mongoose = require('mongoose');

// const queueItemSchema = new mongoose.Schema({
//   overlayToken:    { type: String, required: true, index: true },
//   payload:         { type: Object, required: true },
//   displayDuration: { type: Number, default: 8000 },
//   status:          { type: String, enum: ['PENDING', 'PROCESSING', 'DONE'], default: 'PENDING' },
//   enqueuedAt:      { type: Date, default: Date.now },
//   processedAt:     { type: Date },
// }, { timestamps: true });

// queueItemSchema.index({ overlayToken: 1, status: 1, enqueuedAt: 1 });

// const QueueItem = mongoose.model('QueueItem', queueItemSchema);

// class DonationQueueManager {
//   constructor() {
//     this.processing = new Map();
//     this._cleanupInterval = setInterval(() => this._cleanup(), 30 * 60 * 1000);
//   }

//   async enqueue(overlayToken, payload, io, displayDuration = 8000) {
//     if (!overlayToken || !io) return;

//     try {
//       await QueueItem.create({ overlayToken, payload, displayDuration, status: 'PENDING' });
//       console.log(`[Queue] "${payload.donorName}" masuk antrian`);
//       if (!this.processing.get(overlayToken)) {
//         this._processNext(overlayToken, io);
//       }
//     } catch (err) {
//       console.error('[Queue] ❌ Gagal enqueue:', err.message);
//     }
//   }
  
//   async _processNext(overlayToken, io) {
//     if (this.processing.get(overlayToken) === 'running') return;
//     this.processing.set(overlayToken, 'running');

//     try {
//       const item = await QueueItem.findOneAndUpdate(
//         { overlayToken, status: 'PENDING' },
//         { $set: { status: 'PROCESSING', processedAt: new Date() } },
//         { sort: { enqueuedAt: 1 }, returnDocument: 'after' }
//       );

//       if (!item) {
//         this.processing.set(overlayToken, false);
//         return;
//       }

//       const payload = {
//         ...item.payload,
//         isReplay: item.payload.isReplay || false,
//       };

//       console.log(`[Queue] 🔄 PROCESSING "${payload.donorName}" | Voice: ${!!payload.voiceUrl} | Media: ${!!payload.mediaUrl}`);
//         if (payload.isSongRequest && payload.songData?.videoId) {
//         console.log(`[Queue] 🎵 Emitting Song Request to ${overlayToken}`);
//         io.to(overlayToken).emit('new-song-request', payload);
//       }
//       // ==================== VOICE NOTE ====================
//       else if (payload.voiceUrl && !payload.mediaUrl) {
//         console.log(`[Queue] 🎙️ Emitting Voice Note to ${overlayToken}-voice`);
//         io.to(`${overlayToken}-voice`).emit('new-voice-donation', payload);
//       } 
//       // ==================== MEDIA SHARE ====================
//       else if (payload.mediaUrl && payload.isMediaShare) {
//         console.log(`[Queue] 🎬 Emitting MediaShare to ${overlayToken}-mediashare`);
//         io.to(`${overlayToken}-mediashare`).emit('new-media-donation', payload);
//       } 
//       // ==================== NORMAL ALERT ====================
//       else {
//         console.log(`[Queue] 💜 Emitting Normal Alert to ${overlayToken}`);
//         io.to(overlayToken).emit('new-donation', payload);
//       }

//       // Mark as DONE
//       await QueueItem.findByIdAndUpdate(item._id, { $set: { status: 'DONE' } });

//       const nextDelay = item.displayDuration + 100;

//       this.processing.set(overlayToken, false);
//       setTimeout(() => this._processNext(overlayToken, io), nextDelay);

//     } catch (err) {
//       console.error('[Queue] ❌ _processNext ERROR:', err.message);
//       this.processing.set(overlayToken, false);
//       setTimeout(() => this._processNext(overlayToken, io), 2000);
//     }
//   }

//   async recover(io) {
//     try {
//       const stuck = await QueueItem.updateMany(
//         { status: 'PROCESSING' },
//         { $set: { status: 'PENDING' } }
//       );

//       if (stuck.modifiedCount > 0) {
//         console.log(`[Queue] 🔄 ${stuck.modifiedCount} item direset PROCESSING → PENDING`);
//       }

//       const pendingTokens = await QueueItem.distinct('overlayToken', { status: 'PENDING' });

//       if (pendingTokens.length === 0) {
//         console.log('[Queue] ✅ Tidak ada queue pending saat startup');
//         return;
//       }

//       console.log(`[Queue] 🔄 Melanjutkan ${pendingTokens.length} queue streamer...`);

//       // ✅ OPTIMASI: Jalankan semua recovery paralel, bukan satu-satu
//       await Promise.all(
//         pendingTokens.map(token => {
//           if (!this.processing.get(token)) {
//             return this._processNext(token, io);
//           }
//         })
//       );
//     } catch (err) {
//       console.error('[Queue] ❌ Recovery error:', err.message);
//     }
//   }
 
//   async getQueueLength(overlayToken) {
//     return await QueueItem.countDocuments({
//       overlayToken,
//       status: { $in: ['PENDING', 'PROCESSING'] },
//     });
//   }

//   async _cleanup() {
//     try {
//       const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
//       const result = await QueueItem.deleteMany({
//         status: 'DONE',
//         processedAt: { $lt: oneHourAgo },
//       });
//       if (result.deletedCount > 0) {
//         console.log(`[Queue] 🧹 ${result.deletedCount} item DONE dihapus`);
//       }
//     } catch (err) {
//       console.error('[Queue] ❌ Cleanup error:', err.message);
//     }
//   }

//   destroy() {
//     clearInterval(this._cleanupInterval);
//     this.processing.clear();
//   }
// }

// const donationQueue = new DonationQueueManager();
// process.on('SIGTERM', () => donationQueue.destroy());

// module.exports = { donationQueue, QueueItem };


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