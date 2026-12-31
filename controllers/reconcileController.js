// controllers/reconcileController.js
const { Donation } = require('../models');

// POST /api/reports/reconcile  { rows: [{ orderId, gross, mdr }], apply }
exports.reconcile = async (req, res) => {
  try {
    const { rows, apply } = req.body;
    if (!Array.isArray(rows) || !rows.length || rows.length > 300) {
      return res.status(400).json({ message: 'Kirim 1 sampai 300 baris per permintaan' });
    }

    const found = await Donation.find({ externalId: { $in: rows.map((r) => String(r.orderId)) } })
      .select('externalId grossAmount status')
      .lean();
    const byId = new Map(found.map((d) => [d.externalId, d]));

    const result = { cocok: 0, masalah: [] };
    const updates = [];

    for (const r of rows) {
      const d = byId.get(String(r.orderId));
      const mdr = Number(r.mdr);
      let alasan;
      if (!d) alasan = 'Tidak ada di web';
      else if (d.status !== 'PAID') alasan = `Di gateway dibayar, di web masih ${d.status}`;
      else if (Number(r.gross) !== d.grossAmount) alasan = `Gross beda: web ${d.grossAmount}, file ${r.gross}`;
      else if (!Number.isFinite(mdr) || mdr < 0) alasan = 'Nilai MDR tidak terbaca';

      if (alasan) result.masalah.push({ orderId: r.orderId, alasan });
      else {
        result.cocok++;
        updates.push({ updateOne: { filter: { _id: d._id }, update: { $set: { mdr } } } });
      }
    }

    // Hanya baris cocok yang disimpan. Saldo kreator tidak diubah.
    if (apply === true && updates.length) await Donation.bulkWrite(updates);

    res.json(result);
  } catch (err) {
    console.error('[reconcile]', err);
    res.status(500).json({ message: 'Rekonsiliasi gagal' });
  }
};