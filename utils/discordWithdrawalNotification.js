// utils/discordWithdrawalNotification.js
// Notifikasi penarikan ke webhook Discord ADMIN (bukan webhook milik streamer)
const { User } = require('../models');
const { postToDiscord, describeError } = require('./discordWebhook');

const WEBHOOK_URL = "https://discord.com/api/webhooks/1587226468394737664/wg9BPKc1OB1L7Wx27Z6jPNPQBQQSV1fnQdcWU-6sv_phMiTFSOoSAKPJJUXjAjsvKkeT";
const WITHDRAW_FEE = 4000;

const BLUE = 0x3b82f6;
const GREEN = 0x22c55e;
const RED = 0xef4444;
const YELLOW = 0xf59e0b;

const TYPES = {
  REQUEST: { title: '🔔 Penarikan Baru',       color: BLUE },
  EDIT:    { title: '✏️ Penarikan Diubah',     color: YELLOW },
  DELETE:  { title: '🗑️ Penarikan Dibatalkan', color: RED },
  ACCEPT:  { title: '✅ Penarikan Diterima',   color: GREEN },
  REJECT:  { title: '❌ Penarikan Ditolak',    color: RED },
};

const rupiah = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;

// Input dari user: matikan markdown dan batasi panjang
const clean = (text, max = 100) =>
  String(text ?? '').trim().slice(0, max).replace(/([\\*_~`|>\[\]()#-])/g, '\\$1') || '-';

// Isi blok kode tidak perlu di-escape, cukup buang backtick
const code = (text) => `\`\`\`\n${String(text ?? '').replace(/`/g, '').slice(0, 50) || '-'}\n\`\`\``;

const describeChanges = (before, after) => {
  const labels = {
    amount: 'Nominal',
    paymentMethod: 'Metode',
    channelCode: 'Bank',
    accountNumber: 'Rekening',
    accountName: 'Nama',
  };
  const show = (key, v) => (key === 'amount' ? rupiah(v) : clean(v));

  return Object.keys(labels)
    .filter((k) => String(before[k]) !== String(after[k]))
    .map((k) => `${labels[k]}: ~~${show(k, before[k])}~~ → ${show(k, after[k])}`)
    .join('\n');
};

// Tidak pernah throw: notifikasi gagal tidak boleh menggagalkan penarikan
const notifyWithdrawal = async (type, wd, { before, fee = WITHDRAW_FEE } = {}) => {
  try {
    let username = wd.userId?.username;
    if (!username) {
      const user = await User.findById(wd.userId).select('username').lean();
      username = user?.username;
    }

    const refunded = type === 'DELETE' || type === 'REJECT';
    const label = refunded ? 'Kembali ke saldo' : type === 'ACCEPT' ? 'Sudah ditransfer' : 'Transfer';

    const number = String(wd.accountNumber ?? '').replace(/`/g, '').slice(0, 50) || '-';

    const lines = [
    `${label}: **${rupiah(refunded ? wd.amount : wd.amount - fee)}**`,
    `**${clean(wd.channelCode)}** · ${clean(wd.accountName)}`,
    `\`${number}\` - @${clean(username)}`,
    `tarik ${rupiah(wd.amount)} · fee ${rupiah(fee)}`,
    ];

    if (type === 'EDIT' && before) {
      const changes = describeChanges(before, wd);
      if (changes) lines.push('', changes);
    }
    if (type === 'REJECT' && wd.note) lines.push('', `Alasan: ${clean(wd.note, 500)}`);

    await postToDiscord(WEBHOOK_URL, {
      username: 'taptiptup.web.id',
      allowed_mentions: { parse: [] },
      embeds: [{
        ...TYPES[type],
        description: lines.join('\n'),
        timestamp: new Date().toISOString(),
      }],
    });
  } catch (err) {
    console.error(`[DiscordWD] Gagal kirim ${type}:`, err.response ? describeError(err) : err.message);
  }
};

module.exports = { notifyWithdrawal };