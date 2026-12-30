const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/subathonController');
const auth = require('../middleware/authMiddleware');
const { createRateLimit } = require('../middleware/rateLimit');
const rateLimitAdjust = createRateLimit({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: 'Terlalu banyak perubahan waktu. Coba lagi dalam 1 menit.',
  useEmail: false,
});

router.get('/',          auth, ctrl.getTimer);
router.put('/config',    auth, ctrl.updateConfig);
router.post('/start',    auth, ctrl.start);
router.post('/pause',    auth, ctrl.pause);
router.post('/reset',    auth, ctrl.reset);
router.post('/add-time', auth, ctrl.addTime);
router.get('/public/:token', ctrl.getPublic);
router.post('/public/:token/adjust', rateLimitAdjust, ctrl.adjustPublic);
router.post('/public/:token/start',  rateLimitAdjust, ctrl.startPublic);
router.post('/public/:token/pause',  rateLimitAdjust, ctrl.pausePublic);

module.exports = router;