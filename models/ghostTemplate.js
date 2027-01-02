// models/ghostTemplate.js
const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;

const ghostTemplateSchema = new mongoose.Schema(
  {
    ownerId:      { type: ObjectId, ref: 'User', required: true },
    slot:         { type: Number, required: true, min: 0, max: 4 }, // max 5 template per admin
    name:         { type: String, required: true, maxlength: 30 },
    targetUserId: { type: ObjectId, ref: 'User', required: true },
    donorName:    { type: String, default: '', maxlength: 50 },
    amount:       { type: Number, default: 0, min: 0 },
    message:      { type: String, default: '', maxlength: 500 },
    mediaUrl:     { type: String, default: '', maxlength: 1000 },
    mediaType:    { type: String, enum: ['image', 'youtube'], default: 'image' },
    startTime:    { type: Number, default: 0, min: 0 },
    itemKey:      { type: String, default: null, maxlength: 100 }, // emoji atau path gif
    itemName:     { type: String, default: 'Hadiah', maxlength: 30 },
  },
  { timestamps: true }
);

// Mencegah lebih dari 5 template walau ada request bersamaan
ghostTemplateSchema.index({ ownerId: 1, slot: 1 }, { unique: true });

module.exports = mongoose.model('GhostTemplate', ghostTemplateSchema);