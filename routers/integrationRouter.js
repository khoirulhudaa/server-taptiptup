const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { rateLimitAuth } = require('../middleware/rateLimit');
const DiscordIntegration = require('../models/discordIntegration');
const {
  isValidWebhookUrl, buildDonationPayload, postToDiscord, describeError,
} = require('../utils/discordWebhook');

const testLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: (req) => String(req.user.id),
  message: { message: 'Terlalu sering tes. Coba lagi 1 menit lagi.' },
});

// URL asli tidak pernah dikirim balik ke browser
const toResponse = (doc) => ({
  connected:  Boolean(doc),
  enabled:    doc?.enabled ?? false,
  maskedUrl:  doc ? doc.webhookUrl.replace(/[^/]+$/, `••••••${doc.webhookUrl.slice(-4)}`) : null,
  lastSentAt: doc?.lastSentAt ?? null,
  lastError:  doc?.lastError ?? null,
});

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('[Integrasi Discord]', err.message);
    res.status(500).json({ message: 'Server Error' });
  }
};

router.get('/discord', authMiddleware, rateLimitAuth, handle(async (req, res) => {
  const doc = await DiscordIntegration.findOne({ userId: req.user.id }).lean();
  res.json(toResponse(doc));
}));

router.put('/discord', authMiddleware, rateLimitAuth, handle(async (req, res) => {
  const { webhookUrl, enabled } = req.body;
  const update = {};

  if (webhookUrl !== undefined) {
    const url = String(webhookUrl).trim();
    if (!isValidWebhookUrl(url)) {
      return res.status(400).json({ message: 'URL harus berupa webhook Discord (https://discord.com/api/webhooks/...)' });
    }
    update.webhookUrl = url;
    update.lastError = null;
    update.lastSentAt = null;
  }
  if (typeof enabled === 'boolean') update.enabled = enabled;

  const existing = await DiscordIntegration.exists({ userId: req.user.id });
  if (!existing && !update.webhookUrl) {
    return res.status(400).json({ message: 'Isi URL webhook dulu' });
  }

  const doc = await DiscordIntegration.findOneAndUpdate(
    { userId: req.user.id },
    { $set: update },
    { new: true, upsert: !existing }
  ).lean();
  res.json(toResponse(doc));
}));

router.delete('/discord', authMiddleware, rateLimitAuth, handle(async (req, res) => {
  await DiscordIntegration.deleteOne({ userId: req.user.id });
  res.json(toResponse(null));
}));

router.post('/discord/test', authMiddleware, testLimiter, handle(async (req, res) => {
  const doc = await DiscordIntegration.findOne({ userId: req.user.id }).lean();
  if (!doc) return res.status(400).json({ message: 'Simpan URL webhook dulu' });

  try {
    await postToDiscord(doc.webhookUrl, buildDonationPayload({
      donorName: 'Budi Santoso (TES)',
      amount: 50000,
      message: 'Semangat terus live streaming-nya bang!',
    }));
  } catch (err) {
    const reason = describeError(err);
    await DiscordIntegration.updateOne({ _id: doc._id }, { lastError: reason });
    return res.status(502).json({ message: reason });
  }

  await DiscordIntegration.updateOne({ _id: doc._id }, { lastSentAt: new Date(), lastError: null });
  res.json({ message: 'Pesan tes terkirim ke Discord' });
}));

module.exports = router;