// controllers/ghostTemplateController.js
const mongoose = require('mongoose');
const GhostTemplate = require('../models/ghostTemplate');
const { User } = require('../models');

const MAX_TEMPLATES = 5;
const str = (v, max) => String(v ?? '').slice(0, max);

const toClient = (doc) => ({
  id:           String(doc._id),
  name:         doc.name,
  targetUserId: String(doc.targetUserId?._id || ''),
  username:     doc.targetUserId?.username || '',
  donorName:    doc.donorName,
  amount:       doc.amount,
  message:      doc.message,
  mediaUrl:     doc.mediaUrl,
  mediaType:    doc.mediaType,
  startTime:    doc.startTime,
  itemKey:      doc.itemKey,
  itemName:     doc.itemName,
});

// Validasi + ambil field yang diizinkan saja
const buildData = async (body) => {
  const { targetUserId } = body;
  if (!mongoose.isValidObjectId(targetUserId)) return { error: 'Streamer tidak valid' };

  const streamer = await User.findById(targetUserId).select('username').lean();
  if (!streamer) return { error: 'Streamer tidak ditemukan' };

  const amount = Number(body.amount || 0);
  if (!Number.isFinite(amount) || amount < 0) return { error: 'Nominal tidak valid' };

  return {
    data: {
      targetUserId,
      name:      str(body.name, 30).trim() || str(`@${streamer.username}`, 30),
      donorName: str(body.donorName, 50),
      amount,
      message:   str(body.message, 500),
      mediaUrl:  str(body.mediaUrl, 1000).trim(),
      mediaType: body.mediaType === 'youtube' ? 'youtube' : 'image',
      startTime: Math.max(0, Math.floor(Number(body.startTime) || 0)),
      itemKey:   body.itemKey ? str(body.itemKey, 100) : null,
      itemName:  str(body.itemName, 30).trim() || 'Hadiah',
    },
  };
};

const fail = (res, err) => {
  console.error('[GhostTemplate]', err);
  res.status(500).json({ message: 'Gagal memproses template' });
};

exports.list = async (req, res) => {
  try {
    const docs = await GhostTemplate.find({ ownerId: req.user.id })
      .sort({ createdAt: 1 })
      .populate('targetUserId', 'username')
      .lean();
    res.json({ templates: docs.map(toClient) });
  } catch (err) {
    fail(res, err);
  }
};

exports.create = async (req, res) => {
  try {
    const { data, error } = await buildData(req.body);
    if (error) return res.status(400).json({ message: error });

    const used = await GhostTemplate.find({ ownerId: req.user.id }).select('slot').lean();
    const slot = [...Array(MAX_TEMPLATES).keys()].find((n) => !used.some((t) => t.slot === n));
    if (slot === undefined) {
      return res.status(400).json({ message: `Maksimal ${MAX_TEMPLATES} template` });
    }

    const doc = await GhostTemplate.create({ ...data, ownerId: req.user.id, slot });
    await doc.populate('targetUserId', 'username');
    res.status(201).json({ template: toClient(doc) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Coba simpan sekali lagi' });
    fail(res, err);
  }
};

exports.update = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'ID template tidak valid' });
    }
    const { data, error } = await buildData(req.body);
    if (error) return res.status(400).json({ message: error });

    const doc = await GhostTemplate.findOneAndUpdate(
      { _id: req.params.id, ownerId: req.user.id },
      { $set: data },
      { new: true, runValidators: true }
    ).populate('targetUserId', 'username');

    if (!doc) return res.status(404).json({ message: 'Template tidak ditemukan' });
    res.json({ template: toClient(doc) });
  } catch (err) {
    fail(res, err);
  }
};

exports.remove = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'ID template tidak valid' });
    }
    const doc = await GhostTemplate.findOneAndDelete({ _id: req.params.id, ownerId: req.user.id });
    if (!doc) return res.status(404).json({ message: 'Template tidak ditemukan' });
    res.json({ success: true });
  } catch (err) {
    fail(res, err);
  }
};