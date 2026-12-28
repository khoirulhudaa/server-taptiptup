const axios = require('axios');
const DiscordIntegration = require('../models/discordIntegration');

// Hanya URL webhook Discord asli (mencegah SSRF)
const WEBHOOK_REGEX =
  /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,200}$/;

const isValidWebhookUrl = (url) => typeof url === 'string' && WEBHOOK_REGEX.test(url);

// Teks dari donatur: matikan markdown, potong sesuai batas Discord
const clean = (text, max = 1024) => {
  const safe = String(text ?? '').trim().replace(/([\\*_~`|>\[\]()])/g, '\\$1');
  if (!safe) return '-';
  return safe.length > max ? `${safe.slice(0, max - 3)}...` : safe;
};

const buildDonationPayload = (donation) => {
  const name = clean(donation.donorName || 'Anonim', 80);
  const amount = Number(donation.amount).toLocaleString('id-ID');

  const message = donation.songData?.videoId
    ? `🎵 ${donation.songData.title}`
    : donation.message || (donation.voiceUrl ? '🎙️ Pesan suara' : '');

  return {
    username: 'taptiptup.web.id',
    avatar_url: 'https://taptiptup.web.id/logoNew.png',
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `Terimakasih ${amount} nya ${name} pesan :`,
      description: clean(message, 2000),
      color: 0x3b82f6, // border kiri biru
    }],
  };
};

const postToDiscord = async (url, payload) => {
  if (!isValidWebhookUrl(url)) throw new Error('URL webhook tidak valid');

  const send = () => axios.post(url, payload, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 5000,
    maxRedirects: 0,
  });

  try {
    await send();
  } catch (err) {
    // Kena rate limit: tunggu sebentar lalu coba sekali lagi
    const retryAfter = Number(err.response?.data?.retry_after);
    if (err.response?.status !== 429 || !(retryAfter <= 3)) throw err;
    await new Promise((r) => setTimeout(r, retryAfter * 1000));
    await send();
  }
};

const describeError = (err) => {
  const status = err.response?.status;
  if (status === 401 || status === 404) return 'Webhook tidak ditemukan. Mungkin sudah dihapus di Discord.';
  if (status === 429) return 'Discord sedang membatasi pengiriman (rate limit).';
  if (status) return `Discord menolak kiriman (HTTP ${status}).`;
  return 'Tidak bisa menghubungi Discord.';
};

// Dipanggil dari webhook Midtrans. Tidak pernah throw.
const sendDonationToDiscord = async (donation) => {
  try {
    const userId = donation.userId?._id || donation.userId;
    const config = await DiscordIntegration.findOne({ userId, enabled: true }).lean();
    if (!config) return;

    try {
      await postToDiscord(config.webhookUrl, buildDonationPayload(donation));
      await DiscordIntegration.updateOne({ _id: config._id }, { lastSentAt: new Date(), lastError: null });
    } catch (err) {
      const reason = describeError(err);
      await DiscordIntegration.updateOne({ _id: config._id }, { lastError: reason });
      console.warn(`[Discord] Gagal kirim ${donation.externalId}: ${reason}`);
    }
  } catch (err) {
    console.error('[Discord] Error:', err.message);
  }
};

module.exports = {
  isValidWebhookUrl,
  buildDonationPayload,
  postToDiscord,
  describeError,
  sendDonationToDiscord,
};