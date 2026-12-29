const express = require('express');
const User = require('../models/user');
const auth = require('../middleware/authMiddleware'); // ganti dengan middleware login yang dipakai authRouter

const router = express.Router();
const TIMEOUT = 90_000; // 3x heartbeat: otomatis mati kalau OBS crash atau ditutup

// Dipanggil overlay di OBS. express.json() sudah global di server.js
router.post('/obs', async (req, res) => {
  const { key, isLive } = req.body || {};
  // Cek tipe wajib: mencegah query injection seperti { "$ne": null }
  if (typeof key !== 'string' || !key || typeof isLive !== 'boolean') return res.sendStatus(400);

  try {
    const result = await User.updateOne(
      { overlayToken: key },
      { $set: { obsLiveAt: isLive ? new Date() : null } },
      { timestamps: false }
    );
    res.sendStatus(result.matchedCount ? 204 : 401);
  } catch (err) {
    console.error('[Stream] obs:', err.message);
    res.sendStatus(500);
  }
});

// Dipanggil dashboard
router.get('/status', auth, async (req, res) => {
  console.log('[status] req.user =', req.user); 
  try {
    const user = await User.findById(req.user.id).select('obsLiveAt').lean();
    const isLive = Boolean(user?.obsLiveAt) && Date.now() - user.obsLiveAt.getTime() < TIMEOUT;
    console.log('[status] obsLiveAt =', user?.obsLiveAt);
    res.json({ isLive });
  } catch (err) {
    console.error('[Stream] status:', err.message);
    res.status(500).json({ error: 'Gagal mengambil status' });
  }
});

module.exports = router;