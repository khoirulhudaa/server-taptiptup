const mongoose = require('mongoose');
const { Withdrawal, User } = require('../models');
const { dokuRequest } = require('../utils/doku');
const { notifyWithdrawal } = require('../utils/discordWithdrawalNotification');
const { publishToOverlay } = require('../utils/ablyPublish');

const DOKU_FEE = 1500;

// Hanya bisa mengubah yang masih PENDING, jadi refund cuma sekali
const settle = async (filter, status, extra = {}) => {
  let wd;
  await mongoose.connection.transaction(async (session) => {
    wd = await Withdrawal.findOneAndUpdate(
      { ...filter, status: 'PENDING' },
      { $set: { status, ...extra } },
      { new: true, session }
    );
    if (wd && status === 'FAILED') {
      await User.updateOne(
        { _id: wd.userId },
        { $inc: { availableBalance: wd.amount, walletBalance: wd.amount } },
        { session }
      );
    }
  });
  if (wd) await notifyWithdrawal(status === 'COMPLETED' ? 'ACCEPT' : 'REJECT', wd, { fee: DOKU_FEE });
  return wd;
};

// ── Map channelCode ke kode bank Doku ────────────────────────────────────────
const BANK_CODE_MAP = {
  BCA:     '014',
  BNI:     '009',
  BRI:     '002',
  MANDIRI: '008',
  BSI:     '451',
  DANA:    'DANA',
};

// ── POST /api/disbursement/withdraw ──────────────────────────────────────────
exports.requestWithdrawal = async (req, res) => {
  const { amount, paymentMethod, channelCode, accountNumber, accountName, securityPin } = req.body;
  const userId = req.user.id;

  // Validasi PIN
  if (!securityPin || securityPin.length !== 4) {
    return res.status(400).json({ message: 'PIN keamanan wajib diisi (4 digit)' });
  }
  const userDoc = await User.findById(userId);
  if (!userDoc.validSecurityPin(securityPin)) {
    return res.status(401).json({ message: 'PIN yang kamu masukkan salah' });
  }

  const WITHDRAW_FEE = DOKU_FEE;
  const grossAmount = parseFloat(amount);
  const netAmount = grossAmount - WITHDRAW_FEE;

  if (!grossAmount || isNaN(grossAmount) || grossAmount <= 0)
    return res.status(400).json({ message: 'Nominal tidak valid' });
  if (grossAmount < 10000)
    return res.status(400).json({ message: 'Minimal penarikan adalah Rp 10.000' });
  if (grossAmount > 10000000)
    return res.status(400).json({ message: 'Maksimal penarikan adalah Rp 10.000.000' });
  if (netAmount <= 0)
    return res.status(400).json({ message: 'Nominal terlalu kecil setelah fee' });
  if (!channelCode || !accountNumber || !accountName)
    return res.status(400).json({ message: 'Data rekening tidak lengkap' });

  const bankCode = BANK_CODE_MAP[channelCode];
  if (!bankCode) {
    return res.status(400).json({ message: `Channel ${channelCode} belum didukung` });
  }

  const referenceNo = `wd-${userId}-${Date.now()}`;
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const user = await User.findById(userId).session(session);
    const availableBalance = parseFloat(user?.availableBalance || 0);

    if (grossAmount > availableBalance) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({
        message: `Saldo tidak cukup. Saldo tersedia: Rp ${availableBalance.toLocaleString('id-ID')}`,
      });
    }

    // Potong saldo
    await User.findByIdAndUpdate(
      userId,
      { $inc: { availableBalance: -grossAmount, walletBalance: -grossAmount } },
      { session }
    );

    // Simpan withdrawal dengan status PROCESSING
    const [withdrawal] = await Withdrawal.create([{
      userId,
      amount: grossAmount,
      paymentMethod: paymentMethod || 'BANK',
      channelCode,
      accountNumber,
      accountName,
      status: 'PENDING',
      midtransReference: referenceNo,
      note: null,
    }], { session });

    await session.commitTransaction();
    session.endSession();

    // Kirim ke Doku (di luar transaction)
    try {
      const isDana = channelCode === 'DANA';

      let dokuPayload;
      let dokuPath;

      if (isDana) {
        // E-wallet disbursement
        dokuPath = '/disbursement/v1/transfer/ewallet';
        dokuPayload = {
          transfer_detail: {
            type: 'EWALLET',
            ewallet_code: 'DANA',
            phone_number: accountNumber,
            amount: netAmount,
            currency: 'IDR',
            remark: `Withdrawal @${user.username}`,
          },
          company_info: {
            trx_id: referenceNo,
          },
        };
      } else {
        // Bank transfer
        dokuPath = '/disbursement/v1/transfer/bank-account';
        dokuPayload = {
          transfer_detail: {
            type: 'BANK_ACCOUNT',
            bank_code: bankCode,
            bank_account_number: accountNumber,
            bank_account_name: accountName,
            amount: netAmount,
            currency: 'IDR',
            remark: `Withdrawal @${user.username}`,
          },
          company_info: {
            trx_id: referenceNo,
          },
        };
      }

      const dokuRes = await dokuRequest('POST', dokuPath, dokuPayload);

      // Update withdrawal dengan response Doku
      await Withdrawal.findByIdAndUpdate(withdrawal._id, {
        $set: {
          dokuTransferId: dokuRes?.transfer_detail?.id || null,
          dokuStatus: dokuRes?.transfer_detail?.status || null,
          status: dokuRes?.transfer_detail?.status === 'SUCCESS' ? 'COMPLETED' : 'PENDING',
        }
      });

      console.log(`[Doku Disbursement] ✅ @${user.username} Rp${netAmount} → ${channelCode} ${accountNumber}`);
    } catch (dokuErr) {
      // Doku gagal — tetap simpan sebagai PENDING untuk manual processing
      console.error('[Doku Disbursement] ❌ Error:', dokuErr.response?.data || dokuErr.message);
      await Withdrawal.findByIdAndUpdate(withdrawal._id, {
        $set: { note: `Doku error: ${dokuErr.response?.data?.message || dokuErr.message}` }
      });
    }

    await notifyWithdrawal('REQUEST', withdrawal, { fee: DOKU_FEE });

    return res.json({
      message: '✅ Penarikan berhasil diajukan!',
      referenceNo,
      status: 'PENDING',
      detail: `Rp ${grossAmount.toLocaleString('id-ID')} - fee Rp ${WITHDRAW_FEE.toLocaleString('id-ID')} = Rp ${netAmount.toLocaleString('id-ID')}`,
    });

  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    session.endSession();
    console.error('[requestWithdrawal] Error:', err);
    return res.status(500).json({ message: 'Terjadi kesalahan', error: err.message });
  }
};

// ── GET /api/disbursement/status/:referenceNo ─────────────────────────────────
exports.checkDisbursementStatus = async (req, res) => {
  const { referenceNo } = req.params;

  try {
    let withdrawal = await Withdrawal.findOne({
      midtransReference: referenceNo,
      userId: req.user.id,
    });

    if (!withdrawal) {
      return res.status(404).json({ message: 'Withdrawal tidak ditemukan' });
    }

    // Cek status ke Doku
    if (withdrawal.dokuTransferId) {
      try {
        const dokuRes = await dokuRequest(
          'GET',
          `/disbursement/v1/transfer/${withdrawal.dokuTransferId}`
        );

        const dokuStatus = dokuRes?.transfer_detail?.status;

        if (dokuStatus === 'SUCCESS' || dokuStatus === 'FAILED') {
          const updated = await settle(
            { _id: withdrawal._id },
            dokuStatus === 'SUCCESS' ? 'COMPLETED' : 'FAILED',
            { dokuStatus }
          );
          if (updated) withdrawal = updated;
        } else if (dokuStatus === 'FAILED' && withdrawal.status !== 'FAILED') {
          withdrawal.status = 'FAILED';
          withdrawal.dokuStatus = dokuStatus;
          // Kembalikan saldo
          await User.findByIdAndUpdate(withdrawal.userId, {
            $inc: { availableBalance: withdrawal.amount, walletBalance: withdrawal.amount }
          });
          await withdrawal.save();
        }
      } catch (err) {
        console.error('[CheckStatus] Doku error:', err.message);
      }
    }

    res.json({
      status: withdrawal.status,
      amount: withdrawal.amount,
      channelCode: withdrawal.channelCode,
      accountNumber: withdrawal.accountNumber,
      createdAt: withdrawal.createdAt,
      dokuStatus: withdrawal.dokuStatus || null,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── POST /api/disbursement/webhook ────────────────────────────────────────────
exports.dokuWebhook = async (req, res) => {
  try {
    const { transfer_detail, company_info } = req.body;
    const referenceNo = company_info?.trx_id;
    const status = transfer_detail?.status;

    if (!referenceNo || !status) {
      return res.status(400).json({ message: 'Invalid payload' });
    }

    if (status === 'SUCCESS' || status === 'FAILED') {
      const wd = await settle(
        { midtransReference: referenceNo },
        status === 'SUCCESS' ? 'COMPLETED' : 'FAILED',
        {
          dokuStatus: status,
          ...(status === 'FAILED' && { note: transfer_detail?.failure_reason || 'Gagal dari Doku' }),
        }
      );

      if (wd) {
        const streamer = await User.findById(wd.userId).select('overlayToken').lean();
        if (streamer?.overlayToken) {
          await publishToOverlay(streamer.overlayToken, 'withdrawal-update', {
            status: wd.status,
            amount: wd.amount,
            message: wd.status === 'COMPLETED' ? 'Penarikan berhasil ditransfer!' : 'Penarikan gagal, saldo dikembalikan.',
          });
        }
      }
    }

    res.json({ message: 'OK' });
  } catch (err) {
    console.error('[Doku Webhook]', err);
    res.status(500).json({ message: err.message });
  }
};