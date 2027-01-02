const AnnouncementWebhook = require('../models/announcementWebhook');
const DiscordIntegration = require('../models/discordIntegration'); // sesuaikan nama filenya

const COLORS = { info: 0x3b82f6, warning: 0xf59e0b, update: 0x10b981, promo: 0xec4899, maintenance: 0x64748b };
const WEBHOOK_RE = /^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const send = async ({ _id, webhookUrl, Model = AnnouncementWebhook }, body) => {
  let error = 'Rate limit Discord';
  try {
    if (!WEBHOOK_RE.test(webhookUrl)) throw new Error('URL webhook tidak valid');

    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        await sleep((data.retry_after || 2) * 1000);
        continue;
      }
      error = res.ok ? null : `Discord HTTP ${res.status}`;
      break;
    }
  } catch (err) {
    error = err.message;
  }

  if (_id) {
    await Model.updateOne(
      { _id },
      error ? { lastError: error } : { lastError: null, lastSentAt: new Date() }
    );
  }
  return error;
};

const getTargets = async (urgent) => {
  const primary = await AnnouncementWebhook.find().select('userId webhookUrl').lean();
  if (!urgent) return primary;

  // cadangan: hanya untuk user yang belum punya webhook pengumuman
  const fallback = await DiscordIntegration.find({
    enabled: true,
    userId: { $nin: primary.map((p) => p.userId) },
  }).select('webhookUrl').lean();

  return [...primary, ...fallback.map((f) => ({ ...f, Model: DiscordIntegration }))];
};

module.exports = async (ann, { urgent = false } = {}) => {
  const targets = await getTargets(urgent);

  const body = JSON.stringify({
    username: 'TapTipTup',
    allowed_mentions: { parse: [] },
    embeds: [{
      title: urgent ? `🚨 URGENT: ${ann.title}` : ann.title,
      description: ann.description.replace(/\r\n/g, '\n'),
      color: urgent ? 0xef4444 : COLORS[ann.type] ?? COLORS.info,
      ...(ann.imageUrl && { image: { url: ann.imageUrl } }),
      timestamp: ann.createdAt.toISOString(),
    }],
  });

  for (let i = 0; i < targets.length; i += 5) {
    await Promise.allSettled(targets.slice(i, i + 5).map((t) => send(t, body)));
    await sleep(1000);
  }
};

module.exports.send = send;
module.exports.WEBHOOK_RE = WEBHOOK_RE;