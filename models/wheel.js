const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  label:   { type: String, required: true, maxlength: 30 },
  seconds: { type: Number, default: 0, min: 0 },   // dipakai wheel waktu
  weight:  { type: Number, default: 1, min: 1, max: 1000 }, // makin besar, makin sering keluar
}, { _id: false });

const wheelSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name:   { type: String, required: true, maxlength: 40 },
  type:   { type: String, enum: ['time', 'basic'], default: 'basic' },
  items:  { type: [itemSchema], default: [] },
  style:  { type: Object, default: {} }, // tampilan, suara, animasi (disaring di controller)
  lastSpin: {
    id: String,
    index: Number,
    seconds: Number,
    at: Date,
    applied: Boolean,
  },
}, { timestamps: true });

module.exports = mongoose.model('Wheel', wheelSchema);