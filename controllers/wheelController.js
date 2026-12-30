const crypto = require('crypto');
const Ably = require('ably');
const { Subathon, User, Wheel } = require('../models');
const subathon = require('./subathonController');

const ably = new Ably.Rest(process.env.ABLY_API_KEY);
const MAX_WHEELS = 6;
const MAX_ITEMS = 16;

// Hanya field & nilai yang dikenal yang boleh disimpan
const OPTIONS = {
  shape: ['circle', 'hexagon', 'octagon', 'gear'],
  frame: ['metal', 'solid', 'neon', 'none'],
  pointer: ['arrow', 'triangle', 'pin'],
  animation: ['smooth', 'bounce', 'suspense', 'steady'],
  lampStyle: ['dots', 'chase', 'none'],
  tickSound: ['click', 'wood', 'beep', 'none'],
  winSound: ['fanfare', 'bell', 'none'],
};
const COLOR_KEYS = ['textColor', 'frameColor', 'lampColor', 'pointerColor', 'centerColor', 'centerTextColor'];
const isColor = (v) => /^#[0-9a-f]{6}$/i.test(v);

const cleanStyle = (raw = {}) => {
  const style = {};
  Object.entries(OPTIONS).forEach(([k, list]) => { if (list.includes(raw?.[k])) style[k] = raw[k]; });
  COLOR_KEYS.forEach(k => { if (isColor(raw?.[k])) style[k] = raw[k]; });
  ['centerImage', 'spinSoundUrl', 'winSoundUrl'].forEach(k => {
    const v = String(raw?.[k] || '');
    style[k] = v.startsWith('https://') && v.length <= 500 ? v : '';
  });
  if (Array.isArray(raw?.colors)) {
    const colors = raw.colors.filter(isColor).slice(0, 8);
    if (colors.length >= 2) style.colors = colors;
  }
  if (typeof raw?.lamps === 'boolean') style.lamps = raw.lamps;
  if (typeof raw?.centerText === 'string') style.centerText = raw.centerText.slice(0, 6);
  style.duration = Math.min(15, Math.max(4, Number(raw?.duration) || 6));
  const volume = Number(raw?.volume ?? 70);
  style.volume = Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : 70;
  return style;
};

const spinMs = (wheel) => (Number(wheel.style?.duration) || 6) * 1000;

// Validasi & rapikan input dari dashboard
const clean = (body) => {
  const name = String(body.name || '').trim();
  const type = body.type === 'time' ? 'time' : 'basic';
  const items = (Array.isArray(body.items) ? body.items : []).map(i => ({
    label: String(i.label || '').trim(),
    seconds: type === 'time' ? Math.trunc(Number(i.seconds) || 0) : 0,
    weight: Math.min(1000, Math.max(1, Math.floor(Number(i.weight) || 1))),
  }));

  if (!name) return { error: 'Nama wheel wajib diisi' };
  if (items.length < 2 || items.length > MAX_ITEMS) return { error: `Isi 2 sampai ${MAX_ITEMS} pilihan` };
  if (items.some(i => !i.label)) return { error: 'Semua label wajib diisi' };
  // if (type === 'time' && items.some(i => !i.seconds)) return { error: 'Waktu setiap pilihan tidak boleh 0' };
  return { data: { name, type, items, style: cleanStyle(body.style) } };
};

const pick = (items) => {
  let r = crypto.randomInt(items.reduce((s, i) => s + i.weight, 0));
  return items.findIndex(i => (r -= i.weight) < 0);
};

// Terapkan hasil spin ke subathon, dijamin hanya sekali walau dipanggil OBS dan dashboard
const applySpin = async (req, userId, wheelId, spinId) => {
  const wheel = await Wheel.findOneAndUpdate(
    { _id: wheelId, userId, 'lastSpin.id': spinId, 'lastSpin.applied': false },
    { $set: { 'lastSpin.applied': true } },
    { new: true }
  );
  // if (!wheel || wheel.type !== 'time') return false;
  console.log('[wheel] claim', { found: !!wheel, type: wheel?.type, seconds: wheel?.lastSpin?.seconds });
  if (!wheel || wheel.type !== 'time' || !wheel.lastSpin.seconds) return false;

  const timer = await Subathon.findOne({ userId }) || new Subathon({ userId });
  const before = timer.currentSeconds;
  subathon.addSeconds(timer, wheel.lastSpin.seconds);
  await timer.save();
  console.log('[wheel] timer', {
    before,
    add: wheel.lastSpin.seconds,
    after: timer.currentSeconds,
    max: timer.maxSeconds,
    running: timer.isRunning,
  });
  await subathon.emit(req, userId, 'subathon-updated', timer);
  return true;
};

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (err) {
    console.error('[wheel]', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.list = wrap(async (req, res) => {
  res.json(await Wheel.find({ userId: req.user.id }).sort({ createdAt: 1 }).lean());
});

exports.create = wrap(async (req, res) => {
  const { data, error } = clean(req.body);
  if (error) return res.status(400).json({ message: error });
  if (await Wheel.countDocuments({ userId: req.user.id }) >= MAX_WHEELS) {
    return res.status(400).json({ message: `Maksimal ${MAX_WHEELS} wheel` });
  }
  res.json(await Wheel.create({ ...data, userId: req.user.id }));
});

exports.update = wrap(async (req, res) => {
  const { data, error } = clean(req.body);
  if (error) return res.status(400).json({ message: error });
  const wheel = await Wheel.findOneAndUpdate({ _id: req.params.id, userId: req.user.id }, { $set: data }, { new: true });
  if (!wheel) return res.status(404).json({ message: 'Wheel tidak ditemukan' });
  res.json(wheel);
});

exports.remove = wrap(async (req, res) => {
  await Wheel.deleteOne({ _id: req.params.id, userId: req.user.id });
  res.json({ success: true });
});

exports.spin = wrap(async (req, res) => {
  const wheel = await Wheel.findOne({ _id: req.params.id, userId: req.user.id });
  if (!wheel) return res.status(404).json({ message: 'Wheel tidak ditemukan' });
  if (wheel.items.length < 2) return res.status(400).json({ message: 'Minimal 2 pilihan' });

  const last = wheel.lastSpin;
  if (last?.at && Date.now() - last.at.getTime() < spinMs(wheel)) {
    return res.status(409).json({ message: 'Wheel masih berputar' });
  }
  // hasil sebelumnya belum sempat diklaim (OBS & dashboard tertutup)
  if (last?.id && !last.applied) await applySpin(req, req.user.id, wheel._id, last.id);

  const index = pick(wheel.items);
  const spinId = crypto.randomUUID();
  wheel.lastSpin = { id: spinId, index, seconds: wheel.items[index].seconds, at: new Date(), applied: false };
  await wheel.save();

  const payload = {
    spinId,
    wheelId: String(wheel._id),
    name: wheel.name,
    type: wheel.type,
    items: wheel.items.map(i => ({ label: i.label, weight: i.weight })),
    index,
    style: wheel.style || {},
    durationMs: spinMs(wheel),
  };
  const user = await User.findById(req.user.id).select('overlayToken').lean();
  if (user?.overlayToken) await ably.channels.get(user.overlayToken).publish('wheel-spin', payload);
  res.json(payload);
});

// Publik (pakai overlay token): spin dari klik di widget OBS
exports.spinPublic = wrap(async (req, res) => {
  const user = await User.findOne({ overlayToken: String(req.params.token) }).select('_id').lean();
  if (!user) return res.status(404).json({ message: 'Token tidak valid' });
  req.user = { id: user._id };
  return exports.spin(req, res);
});

// Publik (pakai overlay token): dipanggil setelah animasi selesai
exports.claim = wrap(async (req, res) => {
  const { wheelId, spinId } = req.body;
  const user = await User.findOne({ overlayToken: String(req.params.token) }).select('_id').lean();
  if (!user) return res.status(404).json({ message: 'Token tidak valid' });

  const wheel = await Wheel.findOne({ _id: String(wheelId), userId: user._id }).lean();
  if (!wheel || wheel.lastSpin?.id !== spinId) return res.status(404).json({ message: 'Spin tidak ditemukan' });
  if (Date.now() - new Date(wheel.lastSpin.at).getTime() < spinMs(wheel) - 500) {
    return res.status(425).json({ message: 'Wheel masih berputar' });
  }
  res.json({ applied: await applySpin(req, user._id, wheel._id, spinId) });
});

// Publik (pakai overlay token): daftar wheel untuk widget OBS
exports.publicList = wrap(async (req, res) => {
  const user = await User.findOne({ overlayToken: String(req.params.token) }).select('_id').lean();
  if (!user) return res.status(404).json({ message: 'Token tidak valid' });

  const wheels = await Wheel.find({ userId: user._id }).sort({ createdAt: 1 }).lean();
  res.json(wheels.map(w => ({
    _id: String(w._id),
    name: w.name,
    style: w.style || {},
    items: w.items.map(i => ({ label: i.label, weight: i.weight })),
  })));
});