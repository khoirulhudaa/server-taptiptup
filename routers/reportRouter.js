// routers/reportRouter.js
const router = require('express').Router();
const c = require('../controllers/reportController');
const auth = require('../middleware/authMiddleware');
const superAdmin = require('../middleware/superAdminMiddleware');

router.use(auth, superAdmin);
router.get('/summary', c.summary);
router.get('/donations.csv', c.donationsCsv);
router.get('/payouts.csv', c.payoutsCsv);
router.get('/balances.csv', c.balancesCsv);
router.get('/backup.json', c.backup);
module.exports = router;