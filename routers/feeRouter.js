// routers/feeRouter.js — publik, dipakai halaman donasi dan dashboard
const router = require('express').Router();
const { getFeeRate, getUpcoming } = require('../config/fee');

router.get('/', (req, res) => res.json({ rate: getFeeRate(), upcoming: getUpcoming() }));

module.exports = router;