// controllers/reportController.js
const { Donation, Withdrawal, User, OverlaySetting, AuditLog } = require('../models');

const PT = 'PT TAPTIPTUP DIGITAL NUSANTARA';
const HOLD_MS = 3 * 24 * 60 * 60 * 1000;
const WD_FEE = 4000;

// Isi sesuai tarif di kontrak Midtrans kamu, mis. { qris: g => g * 0.007, bank_transfer: () => 4000 }
// Selama kosong, kolom MDR dibiarkan kosong (tidak ditebak).
const MDR = {};

// Periode dihitung dalam WIB
const range = ({ from, to }) => {
  const start = new Date(`${from}T00:00:00.000+07:00`);
  const end = new Date(`${to}T23:59:59.999+07:00`);
  if (isNaN(start) || isNaN(end) || start > end) {
    throw Object.assign(new Error('Rentang tanggal tidak valid'), { status: 400 });
  }
  return { start, end };
};
const wib = (d) => (d ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') : '');

// Data lama belum punya paidAt / completedAt, jadi pakai perkiraan
const paidDate = { $ifNull: ['$paidAt', { $ifNull: [{ $subtract: ['$availableAt', HOLD_MS] }, '$createdAt'] }] };
const doneDate = { $ifNull: ['$completedAt', '$updatedAt'] };

const cell = (v) => {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`; // cegah formula injection di Excel
  return `"${s.replace(/"/g, '""')}"`;
};
const sendCsv = (res, name, header, rows) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` });
  res.send('\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n'));
};

const donations = async ({ start, end }) => Donation.aggregate([
  { $match: { status: 'PAID' } },
  { $addFields: { tgl: paidDate } },
  { $match: { tgl: { $gte: start, $lte: end } } },
  { $sort: { tgl: 1 } },
  { $lookup: { from: User.collection.name, localField: 'userId', foreignField: '_id', as: 'u' } },
]).allowDiskUse(true);

const payouts = async ({ start, end }) => Withdrawal.aggregate([
  { $match: { status: 'COMPLETED' } },
  { $addFields: { tgl: doneDate } },
  { $match: { tgl: { $gte: start, $lte: end } } },
  { $sort: { tgl: 1 } },
  { $lookup: { from: User.collection.name, localField: 'userId', foreignField: '_id', as: 'u' } },
]).allowDiskUse(true);

// Dana titipan per akhir periode = hak kreator diterima - penarikan yang sudah ditransfer
const balances = async ({ end }) => {
  const sum = (Model, status, tgl, value) => Model.aggregate([
    { $match: { status } },
    { $addFields: { tgl } },
    { $match: { tgl: { $lte: end } } },
    { $group: { _id: '$userId', total: { $sum: value } } },
  ]).allowDiskUse(true);
  const [masuk, keluar, users] = await Promise.all([
    sum(Donation, 'PAID', paidDate, { $ifNull: ['$streamerReceive', '$amount'] }),
    sum(Withdrawal, 'COMPLETED', doneDate, '$amount'),
    User.find().select('username').lean(),
  ]);
  const names = new Map(users.map((u) => [String(u._id), u.username]));
  const out = new Map(keluar.map((k) => [String(k._id), k.total]));
  const ids = new Set([...masuk.map((m) => String(m._id)), ...out.keys()]);
  const inc = new Map(masuk.map((m) => [String(m._id), m.total]));
  return [...ids].map((id) => ({
    id, username: names.get(id) || '(akun dihapus)',
    masuk: inc.get(id) || 0, keluar: out.get(id) || 0,
    saldo: (inc.get(id) || 0) - (out.get(id) || 0),
  }));
};

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res, range(req.query)); }
  catch (err) {
    console.error('[report]', err);
    if (!res.headersSent) res.status(err.status || 500).json({ message: err.message });
    else res.destroy();
  }
};

const fees = (d) => {
  const gross = d.grossAmount || d.amount;
  const hak = d.streamerReceive ?? d.amount;
  const mdr = MDR[d.paymentType] ? Math.round(MDR[d.paymentType](gross)) : null;
  return { gross, hak, fee: gross - hak, mdr };
};

exports.summary = wrap(async (req, res, r) => {
  const [d, w, s] = await Promise.all([donations(r), payouts(r), balances(r)]);
  const total = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  res.json({
    jumlahDonasi: d.length,
    gross: total(d, (x) => fees(x).gross),
    feePlatform: total(d, (x) => fees(x).fee),
    hakKreator: total(d, (x) => fees(x).hak),
    jumlahPayout: w.length,
    ditransfer: total(w, (x) => x.amount - WD_FEE),
    biayaTarik: w.length * WD_FEE,
    danaTitipan: total(s, (x) => x.saldo),
  });
});

exports.donationsCsv = wrap(async (req, res, r) => {
  const rows = (await donations(r)).map((d) => {
    const f = fees(d);
    return [String(d._id), d.externalId, wib(d.tgl), d.u[0]?.username, d.donorName, d.paymentType,
      f.gross, f.mdr, f.fee, f.mdr === null ? '' : f.fee - f.mdr, f.hak];
  });
  sendCsv(res, `donasi_${req.query.from}_${req.query.to}`,
    ['ID', 'Order ID', 'Dibayar (WIB)', 'Kreator', 'Donatur', 'Metode', 'Gross', 'MDR', 'Fee platform', 'Fee setelah MDR', 'Hak kreator'], rows);
});

exports.payoutsCsv = wrap(async (req, res, r) => {
  const rows = (await payouts(r)).map((w) => [String(w._id), w.midtransReference, wib(w.createdAt), wib(w.tgl),
    w.u[0]?.username, w.accountName, w.channelCode, `\t${w.accountNumber}`, w.amount, WD_FEE, w.amount - WD_FEE]);
  sendCsv(res, `payout_${req.query.from}_${req.query.to}`,
    ['ID', 'Referensi', 'Diajukan', 'Ditransfer', 'Kreator', 'Nama rekening', 'Bank', 'No rekening', 'Potong saldo', 'Biaya admin', 'Nominal transfer'], rows);
});

exports.balancesCsv = wrap(async (req, res, r) => {
  const data = await balances(r);
  const rows = data.map((s) => [s.id, s.username, s.masuk, s.keluar, s.saldo]);
  rows.push(['', `TOTAL ${PT}`, '', '', data.reduce((a, s) => a + s.saldo, 0)]);
  sendCsv(res, `saldo_per_${req.query.to}`, ['User ID', 'Kreator', 'Total hak', 'Total ditarik', 'Dana titipan'], rows);
});

// Arsip seluruh data, tanpa password / PIN / secret / token
exports.backup = async (req, res) => {
  try {
    const sources = {
      users: User.find().select('-password -securityPin -verifyPin -verifyPinExpired -twoFactorSecret -resetPasswordToken -resetPasswordExpired -overlayToken'),
      donations: Donation.find(),
      withdrawals: Withdrawal.find(),
      overlaySettings: OverlaySetting.find(),
      auditLogs: AuditLog.find(),
    };
    res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="backup_${wib(new Date()).slice(0, 10)}.json"` });
    res.write(`{"perusahaan":"${PT}","dibuat":"${new Date().toISOString()}"`);
    for (const [key, query] of Object.entries(sources)) {
      res.write(`,"${key}":[`);
      let sep = '';
      for await (const doc of query.lean().cursor()) { res.write(sep + JSON.stringify(doc)); sep = ','; }
      res.write(']');
    }
    res.end('}');
  } catch (err) {
    console.error('[backup]', err);
    res.destroy(); // supaya file terpotong tidak dianggap sukses
  }
};