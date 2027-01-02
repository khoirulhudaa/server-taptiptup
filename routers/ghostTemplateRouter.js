// routers/ghostTemplateRouter.js
const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/ghostTemplateController');
const authMiddleware = require('../middleware/authMiddleware');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');

router.use(authMiddleware, superAdminMiddleware);

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.put('/:id', ctrl.update);
router.delete('/:id', ctrl.remove);

module.exports = router;