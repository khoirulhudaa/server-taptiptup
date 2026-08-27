// routers/overlayRealtimeRouter.js
const express = require('express');
const router = express.Router();
const Ably = require('ably');
const { donationQueue } = require('../utils/donationQueue');

// Client (React overlay di OBS) minta token sementara ini, bukan API key asli.
router.get('/ably-token', async (req, res) => {
  try {
    const ably = new Ably.Rest(process.env.ABLY_API_KEY);
    const tokenRequestData = await ably.auth.createTokenRequest({
      clientId: req.query.token || 'donation-overlay',
    });
    res.json(tokenRequestData);
  } catch (err) {
    console.error('[Ably Token] Error:', err);
    res.status(500).json({ error: 'Failed to generate token' });
  }
});

// Dipanggil overlay React sekali saat pertama kali mount / reconnect,
// untuk ambil donasi yang mungkin terlewat (menggantikan 'join-room' lama).
// ?events=new-donation,new-song-request → wajib diisi spesifik per jenis overlay,
// supaya overlay lain (mediashare/voice) tidak kehilangan pending queue-nya.
router.get('/pending-queue/:overlayToken', async (req, res) => {
  try {
    const eventNames = (req.query.events || '').split(',').map(s => s.trim()).filter(Boolean);
    const items = await donationQueue.getPending(req.params.overlayToken, eventNames);
    res.json({ items });
  } catch (err) {
    console.error('[Pending Queue] Error:', err);
    res.status(500).json({ error: 'Failed to fetch pending queue' });
  }
});

module.exports = router;