const mongoose = require('mongoose');

// Sengaja collection terpisah: OverlaySetting dikirim ke halaman publik donatur
const discordIntegrationSchema = new mongoose.Schema(
  {
    userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    webhookUrl: { type: String, required: true },
    enabled:    { type: Boolean, default: true },
    lastSentAt: { type: Date, default: null },
    lastError:  { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('DiscordIntegration', discordIntegrationSchema);