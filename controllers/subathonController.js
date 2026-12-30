// const { Subathon } = require('../models');
// const Ably = require('ably');
// const ably = new Ably.Rest(process.env.ABLY_API_KEY);

// const formatSeconds = (s) => {
//   const h = Math.floor(s / 3600);
//   const m = Math.floor((s % 3600) / 60);
//   const sec = s % 60;
//   if (h > 0) return `${h}h ${m}m ${sec}s`;
//   return `${m}m ${sec}s`;
// };

// // currentSeconds = nilai saat startedAt; sisa waktu nyata dihitung di server
// const elapsedSeconds = (t) =>
//   t.isRunning && t.startedAt
//     ? Math.max(0, Math.floor((Date.now() - new Date(t.startedAt).getTime()) / 1000))
//     : 0;

// const liveSeconds = (t) => {
//   const base = t.currentSeconds || 0;
//   if (t.mode === 'countup') {
//     const v = base + elapsedSeconds(t);
//     return t.maxSeconds ? Math.min(v, t.maxSeconds) : v;
//   }
//   return Math.max(0, base - elapsedSeconds(t));
// };

// const serialize = (t) => {
//   if (!t) return t;
//   const obj = t.toObject ? t.toObject() : t;
//   return { ...obj, liveSeconds: liveSeconds(obj) };
// };

// // Tambah waktu dari sisa SAAT INI, lalu mulai hitung ulang dari titik ini
// const addSeconds = (timer, seconds) => {
//   let v = liveSeconds(timer) + seconds;
//   if (timer.maxSeconds) v = Math.min(v, timer.maxSeconds);
//   if (timer.isRunning && timer.startedAt) {
//     // geser per detik penuh supaya pecahan detik tidak hilang
//     timer.startedAt = new Date(new Date(timer.startedAt).getTime() + elapsedSeconds(timer) * 1000);
//   }
//   timer.currentSeconds = v;
// };

// // GET — ambil timer milik user
// exports.getTimer = async (req, res) => {
//   try {
//     let timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) {
//       timer = await Subathon.create({ 
//       userId: req.user.id,
//       durationTiers: [  
//         // **FLEKSIBEL untuk kelipatan 1000**
//         { amount: 1000, hours: 0, minutes: 0, seconds: 30 },   // 1k = 30 detik
//         { amount: 5000, hours: 0, minutes: 1, seconds: 0 },    // 5k = 1 menit
//         { amount: 10000, hours: 0, minutes: 2, seconds: 30 },  // 10k = 2m30s
//         { amount: 25000, hours: 0, minutes: 5, seconds: 0 },   // 25k = 5 menit
//         { amount: 50000, hours: 1, minutes: 0, seconds: 0 },   // 50k = 1 jam
//         { amount: 100000, hours: 2, minutes: 30, seconds: 0 }  // 100k = 2 jam 30 menit
//       ]
//     });
//     }
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// // **FIX: updateConfig**
// exports.updateConfig = async (req, res) => {
//   try {
//     const allowed = [
//       'mode', 'initialSeconds', 'autoAddEnabled', 
//       'maxSeconds', 'title', 'durationTiers', 'addSecondsPerAmount', 'addPerAmount'
//     ];
    
//     const update = {};
//     allowed.forEach(k => {
//       const v = req.body[k];
//       // maxSeconds boleh null (tanpa batas)
//       if (v !== undefined && (v !== null || k === 'maxSeconds')) update[k] = v;
//     });

//     if (update.durationTiers?.length > 10) {
//       return res.status(400).json({ message: 'Maksimal 10 tier' });
//     }

//     const timer = await Subathon.findOneAndUpdate(
//       { userId: req.user.id },
//       { $set: update },
//       { new: true, upsert: true }
//     );

//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     console.error('updateConfig error:', err);
//     res.status(500).json({ message: err.message });
//   }
// };

// exports.handleDonationTier = async (req, userId, amount) => {
//   try {
//     const timer = await Subathon.findOne({ userId });
//     if (!timer || !timer.isRunning || !timer.autoAddEnabled) return null;

//     const addedSeconds = timer.getTierSeconds(amount);
//     if (addedSeconds <= 0) return null;

//     addSeconds(timer, addedSeconds);
//     await timer.save();

//     // FIX: sebelumnya pakai variabel `user` yang tidak pernah didefinisikan
//     const { User } = require('../models');
//     const user = await User.findById(userId).select('overlayToken').lean();

//     if (user?.overlayToken) {
//       const channel = ably.channels.get(user.overlayToken);
//       await channel.publish('subathon-updated', serialize(timer));
//       await channel.publish('donation-added-time', {
//         amount,
//         addedSeconds,
//         message: `+${formatSeconds(addedSeconds)}`,
//       });
//     }

//     return { timer, addedSeconds, tierAmount: amount };
//   } catch (err) {
//     console.error('handleDonationTier:', err);
//     return null;
//   }
// };

// // Tambah waktu subathon dari donasi yang sudah dibayar (sistem kelipatan tier)
// exports.handleDonationPaid = async (req, userId, amount) => {
//   try {
//     const timer = await Subathon.findOne({ userId });
//     if (!timer || !timer.isRunning || !timer.autoAddEnabled) return null;

//     // Hitungan kelipatan ada di model (getTierSeconds)
//     const addedSeconds = timer.getTierSeconds(Number(amount));
//     if (addedSeconds <= 0) return null;

//     addSeconds(timer, addedSeconds);
//     await timer.save();

//     const { User } = require('../models');
//     const user = await User.findById(userId).select('overlayToken').lean();

//     if (user?.overlayToken) {
//       const channel = ably.channels.get(user.overlayToken);
//       await channel.publish('subathon-updated', serialize(timer));
//       await channel.publish('donation-added-time', {
//         amount,
//         addedSeconds,
//         message: `+${formatSeconds(addedSeconds)}`,
//       });
//     }

//     return { timer, addedSeconds, tierAmount: amount };
//   } catch (err) {
//     console.error('handleDonationPaid:', err);
//     return null;
//   }
// };

// // POST /start, /pause, /reset, /addTime, /getPublic → SAMA PERSIS
// exports.start = async (req, res) => {
//   try {
//     let timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) timer = new Subathon({ userId: req.user.id });
//     if (!timer.isRunning) {
//       timer.isRunning = true;
//       timer.startedAt = new Date();
//       timer.pausedAt = null;
//       await timer.save();
//     }
//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// exports.pause = async (req, res) => {
//   try {
//     const timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

//     // dihitung di server, nilai dari client diabaikan
//     if (timer.isRunning) {
//       timer.currentSeconds = liveSeconds(timer);
//       timer.isRunning = false;
//       timer.pausedAt = new Date();
//       await timer.save();
//     }
//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// exports.reset = async (req, res) => {
//   try {
//     const timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

//     timer.currentSeconds = timer.initialSeconds;
//     timer.isRunning = false;
//     timer.startedAt = null;
//     timer.pausedAt = null;
//     await timer.save();

//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// exports.addTime = async (req, res) => {
//   try {
//     const { seconds } = req.body;
//     if (!seconds || seconds <= 0) return res.status(400).json({ message: 'seconds harus > 0' });

//     const timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

//     addSeconds(timer, Number(seconds));
//     await timer.save();

//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// exports.getPublic = async (req, res) => {
//   try {
//     const { User } = require('../models');
//     const user = await User.findOne({ overlayToken: req.params.token }).lean();
//     if (!user) return res.status(404).json({ message: 'Not found' });

//     const timer = await Subathon.findOne({ userId: user._id }).lean();
//     res.json(serialize(timer) || {});
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// const _emit = async (req, userId, event, data) => {
//   try {
//     const { User } = require('../models');
//     const u = await User.findById(userId);
//     if (u?.overlayToken) {
//       const channel = ably.channels.get(u.overlayToken);
//       await channel.publish(event, serialize(data));
//     }
//   } catch (_) {}
// };


const { Subathon } = require('../models');
const Ably = require('ably');
const ably = new Ably.Rest(process.env.ABLY_API_KEY);

const formatSeconds = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
};

// currentSeconds = nilai saat startedAt; sisa waktu nyata dihitung di server
const elapsedSeconds = (t) =>
  t.isRunning && t.startedAt
    ? Math.max(0, Math.floor((Date.now() - new Date(t.startedAt).getTime()) / 1000))
    : 0;

const liveSeconds = (t) => {
  const base = t.currentSeconds || 0;
  if (t.mode === 'countup') {
    const v = base + elapsedSeconds(t);
    return t.maxSeconds ? Math.min(v, t.maxSeconds) : v;
  }
  return Math.max(0, base - elapsedSeconds(t));
};

const serialize = (t) => {
  if (!t) return t;
  const obj = t.toObject ? t.toObject() : t;
  return { ...obj, liveSeconds: liveSeconds(obj) };
};

// Tambah waktu dari sisa SAAT INI, lalu mulai hitung ulang dari titik ini
const addSeconds = (timer, seconds) => {
  // let v = liveSeconds(timer) + seconds;
  let v = Math.max(0, liveSeconds(timer) + seconds);
  if (timer.maxSeconds) v = Math.min(v, timer.maxSeconds);
  if (timer.isRunning && timer.startedAt) {
    // geser per detik penuh supaya pecahan detik tidak hilang
    timer.startedAt = new Date(new Date(timer.startedAt).getTime() + elapsedSeconds(timer) * 1000);
  }
  timer.currentSeconds = v;
};

// GET — ambil timer milik user
exports.getTimer = async (req, res) => {
  try {
    let timer = await Subathon.findOne({ userId: req.user.id });
    if (!timer) {
      timer = await Subathon.create({ 
      userId: req.user.id,
      durationTiers: [  
        // **FLEKSIBEL untuk kelipatan 1000**
        { amount: 1000, hours: 0, minutes: 0, seconds: 30 },   // 1k = 30 detik
        { amount: 5000, hours: 0, minutes: 1, seconds: 0 },    // 5k = 1 menit
        { amount: 10000, hours: 0, minutes: 2, seconds: 30 },  // 10k = 2m30s
        { amount: 25000, hours: 0, minutes: 5, seconds: 0 },   // 25k = 5 menit
        { amount: 50000, hours: 1, minutes: 0, seconds: 0 },   // 50k = 1 jam
        { amount: 100000, hours: 2, minutes: 30, seconds: 0 }  // 100k = 2 jam 30 menit
      ]
    });
    }
    res.json(serialize(timer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// **FIX: updateConfig**
exports.updateConfig = async (req, res) => {
  try {
    const allowed = [
      'mode', 'initialSeconds', 'autoAddEnabled', 
      'maxSeconds', 'title', 'durationTiers', 'addSecondsPerAmount', 'addPerAmount'
    ];
    
    const update = {};
    allowed.forEach(k => {
      const v = req.body[k];
      // maxSeconds boleh null (tanpa batas)
      if (v !== undefined && (v !== null || k === 'maxSeconds')) update[k] = v;
    });

    if (update.durationTiers?.length > 10) {
      return res.status(400).json({ message: 'Maksimal 10 tier' });
    }

    const timer = await Subathon.findOneAndUpdate(
      { userId: req.user.id },
      { $set: update },
      { new: true, upsert: true }
    );

    _emit(req, req.user.id, 'subathon-updated', timer);
    res.json(serialize(timer));
  } catch (err) {
    console.error('updateConfig error:', err);
    res.status(500).json({ message: err.message });
  }
};

exports.handleDonationTier = async (req, userId, amount) => {
  try {
    const timer = await Subathon.findOne({ userId });
    if (!timer || !timer.isRunning || !timer.autoAddEnabled) return null;

    const addedSeconds = timer.getTierSeconds(amount);
    if (addedSeconds <= 0) return null;

    addSeconds(timer, addedSeconds);
    await timer.save();

    // FIX: sebelumnya pakai variabel `user` yang tidak pernah didefinisikan
    const { User } = require('../models');
    const user = await User.findById(userId).select('overlayToken').lean();

    if (user?.overlayToken) {
      const channel = ably.channels.get(user.overlayToken);
      await channel.publish('subathon-updated', serialize(timer));
      await channel.publish('donation-added-time', {
        amount,
        addedSeconds,
        message: `+${formatSeconds(addedSeconds)}`,
      });
    }

    return { timer, addedSeconds, tierAmount: amount };
  } catch (err) {
    console.error('handleDonationTier:', err);
    return null;
  }
};

// **FINAL: handleDonationPaid (FIXED)**
// exports.handleDonationPaid = async (req, userId, amount) => { // ✅ req ditambah
//   try {
//     // 1. Coba tier exact match DULU
//     const tierResult = await exports.handleDonationTier(req, userId, amount);
//     if (tierResult) return tierResult;
    
//     // 2. Fallback sistem lama
//     const timer = await Subathon.findOne({ userId });
//     if (!timer || !timer.isRunning || !timer.autoAddEnabled) return null;

//     const units = Math.floor(amount / (timer.addPerAmount || 10000));
//     const add = units * (timer.addSecondsPerAmount || 60);
    
//     if (add <= 0) return null;

//     addSeconds(timer, add);
//     await timer.save();
//     await _emit(req, userId, 'subathon-updated', timer);

//     console.log(`✅ Fallback: Rp${amount.toLocaleString()} → +${formatSeconds(add)}`);

//     return { timer, added: add, fallback: true };
//   } catch (err) {
//     console.error('handleDonationPaid:', err);
//     return null;
//   }
// };

// Tambah waktu subathon dari donasi yang sudah dibayar (sistem kelipatan tier)
exports.handleDonationPaid = async (req, userId, amount) => {
  try {
    const timer = await Subathon.findOne({ userId });
    if (!timer || !timer.isRunning || !timer.autoAddEnabled) return null;

    // Hitungan kelipatan ada di model (getTierSeconds)
    const addedSeconds = timer.getTierSeconds(Number(amount));
    if (addedSeconds <= 0) return null;

    addSeconds(timer, addedSeconds);
    await timer.save();

    const { User } = require('../models');
    const user = await User.findById(userId).select('overlayToken').lean();

    if (user?.overlayToken) {
      const channel = ably.channels.get(user.overlayToken);
      await channel.publish('subathon-updated', serialize(timer));
      await channel.publish('donation-added-time', {
        amount,
        addedSeconds,
        message: `+${formatSeconds(addedSeconds)}`,
      });
    }

    return { timer, addedSeconds, tierAmount: amount };
  } catch (err) {
    console.error('handleDonationPaid:', err);
    return null;
  }
};

// POST /start, /pause, /reset, /addTime, /getPublic → SAMA PERSIS
exports.start = async (req, res) => {
  try {
    let timer = await Subathon.findOne({ userId: req.user.id });
    if (!timer) timer = new Subathon({ userId: req.user.id });
    if (!timer.isRunning) {
      timer.isRunning = true;
      timer.startedAt = new Date();
      timer.pausedAt = null;
      await timer.save();
    }
    _emit(req, req.user.id, 'subathon-updated', timer);
    res.json(serialize(timer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.pause = async (req, res) => {
  try {
    const timer = await Subathon.findOne({ userId: req.user.id });
    if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

    // dihitung di server, nilai dari client diabaikan
    if (timer.isRunning) {
      timer.currentSeconds = liveSeconds(timer);
      timer.isRunning = false;
      timer.pausedAt = new Date();
      await timer.save();
    }
    _emit(req, req.user.id, 'subathon-updated', timer);
    res.json(serialize(timer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.reset = async (req, res) => {
  try {
    const timer = await Subathon.findOne({ userId: req.user.id });
    if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

    timer.currentSeconds = timer.initialSeconds;
    timer.isRunning = false;
    timer.startedAt = null;
    timer.pausedAt = null;
    await timer.save();

    _emit(req, req.user.id, 'subathon-updated', timer);
    res.json(serialize(timer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// exports.addTime = async (req, res) => {
//   try {
//     const { seconds } = req.body;
//     if (!seconds || seconds <= 0) return res.status(400).json({ message: 'seconds harus > 0' });

//     const timer = await Subathon.findOne({ userId: req.user.id });
//     if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

//     addSeconds(timer, Number(seconds));
//     await timer.save();

//     _emit(req, req.user.id, 'subathon-updated', timer);
//     res.json(serialize(timer));
//   } catch (err) {
//     res.status(500).json({ message: err.message });
//   }
// };

// seconds positif = tambah, negatif = kurangi
const adjustTimer = async (req, res, userId) => {
  try {
    const seconds = Math.trunc(Number(req.body.seconds));
    if (!seconds || Math.abs(seconds) > 999 * 3600) {
      return res.status(400).json({ message: 'Jumlah waktu tidak valid' });
    }

    const timer = await Subathon.findOne({ userId });
    if (!timer) return res.status(404).json({ message: 'Timer tidak ditemukan' });

    addSeconds(timer, seconds);
    await timer.save();

    _emit(req, userId, 'subathon-updated', timer);
    res.json(serialize(timer));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.addTime = (req, res) => adjustTimer(req, res, req.user.id);

// untuk tombol gear di widget OBS
exports.adjustPublic = async (req, res) => {
  try {
    const { User } = require('../models');
    const user = await User.findOne({ overlayToken: req.params.token }).lean();
    if (!user) return res.status(404).json({ message: 'Token tidak valid' });
    return adjustTimer(req, res, user._id);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
  
  exports.getPublic = async (req, res) => {
};
  try {
    const { User } = require('../models');
    const user = await User.findOne({ overlayToken: req.params.token }).lean();
    if (!user) return res.status(404).json({ message: 'Not found' });

    const timer = await Subathon.findOne({ userId: user._id }).lean();
    res.json(serialize(timer) || {});
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const _emit = async (req, userId, event, data) => {
  try {
    const { User } = require('../models');
    const u = await User.findById(userId);
    if (u?.overlayToken) {
      const channel = ably.channels.get(u.overlayToken);
      await channel.publish(event, serialize(data));
    }
  } catch (_) {}
};

// dipakai wheelController
exports.addSeconds = addSeconds;
exports.emit = _emit;