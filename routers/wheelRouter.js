const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/wheelController');
const auth = require('../middleware/authMiddleware');

router.get('/',             auth, ctrl.list);
router.post('/',            auth, ctrl.create);
router.put('/:id',          auth, ctrl.update);
router.delete('/:id',       auth, ctrl.remove);
router.post('/:id/spin',    auth, ctrl.spin);
router.post('/public/:token/claim', ctrl.claim);

router.get('/public/:token', ctrl.publicList);

module.exports = router;