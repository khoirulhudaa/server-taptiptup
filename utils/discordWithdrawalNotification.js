// utils/discordWithdrawalNotification.js
// Notifikasi penarikan ke webhook Discord ADMIN (bukan webhook milik streamer)
const { User } = require('../models');
const { postToDiscord, describeError } = require('./discordWebhook');

const WITHDRAW_FEE = 4000;

const TYPES = {
  REQUEST: { title: '🔔 Permintaan Penarikan Baru', color: 0xf59e0b },
  EDIT:    { title: '✏️ Penarikan Diubah',          color: 0x3b82f6 },
  DELETE:  { title: '🗑️ Penarikan Dibatalkan',      color: 0x64748b },
  ACCEPT:  { title: '✅ Penarikan Diterima',        color: 0x22c55e },
  REJECT:  { title: '❌ Penarikan Ditolak',         color: 0xef4444 },
};

const rupiah = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;

// Input dari user: matikan markdown dan batasi panjang
const clean = (text, max = 200) => {
  const safe = String(text ?? '').trim().replace(/([\\*_~`|>\[\]()])/g, '\\$1');
  return safe ? safe.slice(0, max) : '-';
};

const field = (name, value, inline = true) => ({ name, value, inline });

const describeChanges = (before, after) => {
  const labels = {
    amount: 'Nominal',
    paymentMethod: 'Metode',
    channelCode: 'Bank / E-wallet',
    accountNumber: 'No. Rekening',
    accountName: 'Nama',
  };
  const show = (key, v) => (key === 'amount' ? rupiah(v) : clean(v));

  return Object.keys(labels)
    .filter((k) => String(before[k]) !== String(after[k]))
    .map((k) => `${labels[k]}: ${show(k, before[k])} → ${show(k, after[k])}`)
    .join('\n') || 'Tidak ada perubahan';
};

// Tidak pernah throw: notifikasi gagal tidak boleh menggagalkan penarikan
const notifyWithdrawal = async (type, wd, { before } = {}) => {
console.log('[DiscordWD] dipanggil:', type);
  try {
    const url = "https://discord.com/api/webhooks/1587226468394737664/wg9BPKc1OB1L7Wx27Z6jPNPQBQQSV1fnQdcWU-6sv_phMiTFSOoSAKPJJUXjAjsvKkeT";
    if (!url) {
      console.warn('[DiscordWD] DISCORD_WD_WEBHOOK_URL belum diisi');
      return;
    }

    let username = wd.userId?.username;
    if (!username) {
      const user = await User.findById(wd.userId).select('username').lean();
      username = user?.username;
    }

    const fields = [
      field('Streamer', `@${clean(username)}`),
      field('Nominal', rupiah(wd.amount)),
      field('Harus ditransfer', `**${rupiah(wd.amount - WITHDRAW_FEE)}**`),
      field('Metode', clean(wd.paymentMethod)),
      field('Bank / E-wallet', clean(wd.channelCode)),
      field('No. Rekening', clean(wd.accountNumber)),
      field('Nama Pemilik', clean(wd.accountName)),
      field('Referensi', clean(wd.midtransReference), false),
    ];

    if (type === 'EDIT' && before) fields.push(field('Perubahan', describeChanges(before, wd).slice(0, 1024), false));
    if (type === 'REJECT') fields.push(field('Alasan', clean(wd.note, 1000), false));
    if (type === 'REJECT' || type === 'DELETE') fields.push(field('Saldo dikembalikan', rupiah(wd.amount), false));

    await postToDiscord(url, {
      username: 'taptiptup.web.id',
      allowed_mentions: { parse: [] },
      embeds: [{ ...TYPES[type], fields, timestamp: new Date().toISOString() }],
    });
    console.log('[DiscordWD] terkirim:', type);
  } catch (err) {
    console.error(`[DiscordWD] Gagal kirim ${type}:`, err.response ? describeError(err) : err.message);
  }
};

module.exports = { notifyWithdrawal };