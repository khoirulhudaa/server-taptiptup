// controllers/withdrawalEditController.js
const mongoose = require('mongoose');
const speakeasy = require('speakeasy');
const rateLimit = require('express-rate-limit');
const { Withdrawal, User, AuditLog } = require('../models');
// const { sendWithdrawalNotification } = require('../utils/telegramNotification');
const { notifyWithdrawal } = require('../utils/discordWithdrawalNotification');

const EDIT_WINDOW_MS = 30 * 60 * 1000;
// const WITHDRAW_FEE = 4000;
const MIN_WITHDRAW = 20000;
const MAX_WITHDRAW = 10000000;
const MAX_DAILY = 10000000;
const CHANNELS = {
  BANK: ['BCA', 'BNI', 'MANDIRI', 'BRI', 'BSI', 'CIMB', 'PERMATA', 'BTN', 'DANAMON', 'MAYBANK', 'BJB'],
  EWALLET: ['DANA', 'GOPAY', 'OVO', 'SHOPEEPAY', 'LINKAJA'],
};

const fail = (status, message) => Object.assign(new Error(message), { status });

// Hanya milik sendiri, masih PENDING, belum ke Doku, umur < 30 menit
const findEditable = async (id, userId, session) => {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Penarikan tidak ditemukan');
  const wd = await Withdrawal.findOne({ _id: id, userId }).session(session);
  if (!wd) throw fail(404, 'Penarikan tidak ditemukan');
  if (wd.status !== 'PENDING' || wd.dokuTransferId) throw fail(400, 'Penarikan sudah diproses');
  if (Date.now() - wd.createdAt.getTime() >= EDIT_WINDOW_MS) {
    throw fail(400, 'Batas waktu 30 menit sudah lewat');
  }
  return wd;
};

const audit = (req, action, details, session) =>
  AuditLog.create([{
    userId: req.user.id,
    action,
    details,
    ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
    timestamp: new Date(),
  }], { session });

// Gagal kirim notifikasi tidak boleh menggagalkan transaksi yang sudah tersimpan
// const notify = async (userId, wd, label) => {
//   try {
//     const user = await User.findById(userId).select('username').lean();
//     await sendWithdrawalNotification({
//       username: user?.username,
//       amount: wd.amount - WITHDRAW_FEE,
//       paymentMethod: wd.paymentMethod,
//       channelCode: wd.channelCode,
//       accountNumber: wd.accountNumber,
//       accountName: `${wd.accountName} (${label})`,
//     });
//   } catch (err) {
//     console.error('[withdrawNotify]', err.message);
//   }
// };

const handle = (res, err, tag) => {
  if (!err.status) console.error(`[${tag}]`, err);
  res.status(err.status || 500).json({ message: err.status ? err.message : 'Terjadi kesalahan sistem' });
};

exports.editRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { message: 'Terlalu banyak percobaan edit. Coba lagi dalam 15 menit.' },
  standardHeaders: true,
  legacyHeaders: false,
});

exports.updateWithdrawal = async (req, res) => {
  const userId = req.user.id;
  const { paymentMethod, channelCode, totpCode } = req.body;
  const accountNumber = String(req.body.accountNumber || '').trim();
  const accountName = String(req.body.accountName || '').trim();
  const amount = Number(req.body.amount);

  let session;
  try {
    if (!Number.isInteger(amount) || amount < MIN_WITHDRAW || amount > MAX_WITHDRAW) {
      throw fail(400, 'Nominal tidak valid');
    }
    if (!CHANNELS[paymentMethod]?.includes(channelCode)) throw fail(400, 'Bank / e-wallet tidak valid');
    if (!accountNumber || !accountName) throw fail(400, 'Data rekening tidak lengkap');

    const user = await User.findById(userId);
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) throw fail(400, 'Google Authenticator belum diaktifkan');
    const validTotp = /^\d{6}$/.test(totpCode || '') && speakeasy.totp.verify({
      secret: user.twoFactorSecret, encoding: 'base32', token: totpCode, window: 0,
    });
    if (!validTotp) throw fail(401, 'Kode Google Authenticator salah atau kadaluarsa');

    session = await mongoose.startSession();
    let saved, before; // sebelumnya: let saved;
    await session.withTransaction(async () => {
      const wd = await findEditable(req.params.id, userId, session);
      before = wd.toObject();
      const oldAmount = wd.amount;
      const diff = amount - oldAmount; // positif = potong saldo lagi, negatif = kembalikan

      if (diff > 0) {
        const startOfDay = new Date(wd.createdAt);
        startOfDay.setHours(0, 0, 0, 0);
        const [sum] = await Withdrawal.aggregate([
          { $match: { userId: wd.userId, _id: { $ne: wd._id }, status: { $in: ['PENDING', 'COMPLETED'] }, createdAt: { $gte: startOfDay } } },
          { $group: { _id: null, total: { $sum: '$amount' } } },
        ]).session(session);
        if ((sum?.total || 0) + amount > MAX_DAILY) throw fail(400, 'Batas penarikan harian terlampaui');
      }

      if (diff !== 0) {
        const updated = await User.findOneAndUpdate(
          { _id: userId, ...(diff > 0 && { availableBalance: { $gte: diff } }) },
          { $inc: { availableBalance: -diff, walletBalance: -diff } },
          { session, new: true }
        );
        if (!updated) throw fail(400, 'Saldo tidak mencukupi');
      }

      Object.assign(wd, { amount, paymentMethod, channelCode, accountNumber, accountName });
      await wd.save({ session });
      await audit(req, 'WITHDRAW_EDITED', { withdrawalId: wd._id, oldAmount, amount, channelCode }, session);
      saved = wd;
    });

    await notifyWithdrawal('EDIT', saved, { before });
    res.json({ message: 'Penarikan diperbarui' });
  } catch (err) {
    handle(res, err, 'updateWithdrawal');
  } finally {
    session?.endSession();
  }
};

exports.deleteWithdrawal = async (req, res) => {
  const userId = req.user.id;
  let session;
  try {
    session = await mongoose.startSession();
    let removed;
    await session.withTransaction(async () => {
      const wd = await findEditable(req.params.id, userId, session);
      await User.findByIdAndUpdate(
        userId,
        { $inc: { availableBalance: wd.amount, walletBalance: wd.amount } },
        { session }
      );
      await wd.deleteOne({ session });
      await audit(req, 'WITHDRAW_DELETED', {
        withdrawalId: wd._id, amount: wd.amount, channelCode: wd.channelCode, referenceNo: wd.midtransReference,
      }, session);
      removed = wd;
    });

    await notifyWithdrawal('DELETE', removed);
    res.json({ message: 'Penarikan dihapus' });
  } catch (err) {
    handle(res, err, 'deleteWithdrawal');
  } finally {
    session?.endSession();
  }
};