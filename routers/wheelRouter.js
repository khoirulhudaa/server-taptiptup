const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/wheelController');
const auth = require('../middleware/authMiddleware');
const { createRateLimit } = require('../middleware/rateLimit');
const rateLimitSpin = createRateLimit({
  windowMs: 60 * 1000,
  maxRequests: 20,
  message: 'Terlalu sering spin. Coba lagi dalam 1 menit.',
  useEmail: false,
});

router.get('/',             auth, ctrl.list);
router.post('/',            auth, ctrl.create);
router.put('/:id',          auth, ctrl.update);
router.delete('/:id',       auth, ctrl.remove);
router.post('/:id/spin',    auth, ctrl.spin);
router.post('/test-donation', auth, rateLimitSpin, ctrl.testDonation);
router.post('/public/:token/claim', ctrl.claim);
router.post('/public/:token/spin/:id', rateLimitSpin, ctrl.spinPublic);

router.get('/public/:token', ctrl.publicList);

module.exports = router;