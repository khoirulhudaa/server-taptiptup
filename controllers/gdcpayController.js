// controllers/gdcpayController.js
const { Donation } = require('../models');
const gdc = require('../utils/gdcpay');
const settleDonation = require('../utils/settleDonation');

// Tanya status ke GDC, lunasi kalau sukses
const syncDonation = async (req, donation) => {
  const result = await gdc.queryQris({
    orderId: donation.externalId,
    referenceNo: donation.gatewayRef,
    externalId: donation.gatewayExternalId,
  });

  // "00" = sukses menurut standar SNAP BI ("03" = pending menurut dokumen GDC)
  if (result.latestTransactionStatus !== '00') return 'PENDING';

  const paid = Number(result.amount?.value);
  if (paid !== Number(donation.grossAmount)) {
    console.error(`[GDC] Nominal tidak cocok ${donation.externalId}: ${paid} != ${donation.grossAmount}`);
    return 'PENDING';
  }

  await settleDonation(req, donation.externalId, 'qris');
  return 'PAID';
};

// GET /gdcpay/status/:orderId — dipanggil frontend selama modal QR terbuka
exports.getStatus = async (req, res) => {
  try {
    const donation = await Donation.findOne({ externalId: req.params.orderId }).lean();
    if (!donation?.gatewayExternalId) return res.status(404).json({ message: 'Donasi tidak ditemukan' });
    if (donation.status !== 'PENDING') return res.json({ status: donation.status });

    res.json({ status: await syncDonation(req, donation) });
  } catch (err) {
    console.error('[GDC status]', err.message);
    res.status(502).json({ message: 'Gagal mengecek status' });
  }
};

// POST /gdcpay/reconcile — dipanggil cron, untuk donatur yang menutup halaman setelah bayar
exports.reconcile = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers['x-cron-secret'] !== secret) return res.status(401).json({ message: 'Unauthorized' });

  try {
    const pending = await Donation.find({
      status: 'PENDING',
      gatewayExternalId: { $ne: null },
      createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    }).sort({ lastCheckedAt: 1 }).limit(20).lean();

    let paid = 0;
    for (const donation of pending) {
      try {
        await Donation.updateOne({ _id: donation._id }, { $set: { lastCheckedAt: new Date() } });
        if (await syncDonation(req, donation) === 'PAID') paid++;
      } catch (err) {
        console.error('[GDC reconcile]', donation.externalId, err.message);
      }
    }
    res.json({ checked: pending.length, paid });
  } catch (err) {
    console.error('[GDC reconcile]', err);
    res.status(500).json({ message: 'Reconcile gagal' });
  }
};