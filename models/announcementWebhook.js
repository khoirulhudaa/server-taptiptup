const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  webhookUrl: { type: String, required: true },
  lastSentAt: { type: Date, default: null },
  lastError:  { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('AnnouncementWebhook', schema);