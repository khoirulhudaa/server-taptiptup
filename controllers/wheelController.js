const crypto = require('crypto');
const Ably = require('ably');
const { Subathon, User, Wheel } = require('../models');
const subathon = require('./subathonController');
const { OverlaySetting } = require('../models');
const { donationQueue } = require('../utils/donationQueue');
const { getDisplayDuration } = require('../utils/helpers');

const ably = new Ably.Rest(process.env.ABLY_API_KEY);
const MAX_WHEELS = 6;
const MAX_ITEMS = 16;
const MAX_TRIGGERS = 10;
const STALE_MS = 10 * 60 * 1000;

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
const fits = (mode) => (item) =>
  mode === 'plus' ? item.seconds > 0 : mode === 'minus' ? item.seconds < 0 : true;

// Validasi & rapikan input dari dashboard
const clean = (body) => {
  const name = String(body.name || '').trim();
  const type = body.type === 'time' ? 'time' : 'basic';
  const items = (Array.isArray(body.items) ? body.items : []).map(i => ({
    label: String(i.label || '').trim(),
    seconds: type === 'time' ? Math.trunc(Number(i.seconds) || 0) : 0,
    weight: Math.min(1000, Math.max(1, Math.floor(Number(i.weight) || 1))),
  }));
  const triggers = (Array.isArray(body.triggers) ? body.triggers : []).map(t => ({
    amount: Math.floor(Number(t?.amount) || 0),
    spins: Math.min(10, Math.max(1, Math.floor(Number(t?.spins) || 1))),
    mode: type === 'time' && ['plus', 'minus'].includes(t?.mode) ? t.mode : 'any',
  }));

  if (!name) return { error: 'Nama wheel wajib diisi' };
  if (items.length < 2 || items.length > MAX_ITEMS) return { error: `Isi 2 sampai ${MAX_ITEMS} pilihan` };
  if (items.some(i => !i.label)) return { error: 'Semua label wajib diisi' };
  if (triggers.length > MAX_TRIGGERS) return { error: `Maksimal ${MAX_TRIGGERS} nominal` };
  if (triggers.some(t => t.amount < 1000)) return { error: 'Nominal pemicu minimal Rp 1.000' };
  if (new Set(triggers.map(t => t.amount)).size !== triggers.length) return { error: 'Nominal pemicu tidak boleh sama' };
  if (triggers.some(t => !items.some(fits(t.mode)))) return { error: 'Tidak ada pilihan yang cocok dengan hasil +/− waktu' };
  return { data: { name, type, items, triggers, style: cleanStyle(body.style) } };
};

// Acak berbobot, hanya di antara pilihan yang sesuai mode
const pick = (items, mode = 'any') => {
  const pool = items.map((item, index) => ({ item, index })).filter(p => fits(mode)(p.item));
  if (!pool.length) return -1;
  let r = crypto.randomInt(pool.reduce((s, p) => s + p.item.weight, 0));
  return pool.find(p => (r -= p.item.weight) < 0).index;
};

const toPayload = (wheel, spinId, index) => ({
  spinId,
  wheelId: String(wheel._id),
  name: wheel.name,
  type: wheel.type,
  items: wheel.items.map(i => ({ label: i.label, weight: i.weight })),
  index,
  style: wheel.style || {},
  durationMs: spinMs(wheel),
});

const addTime = async (req, userId, seconds) => {
  const timer = await Subathon.findOne({ userId }) || new Subathon({ userId });
  subathon.addSeconds(timer, seconds);
  await timer.save();
  await subathon.emit(req, userId, 'subathon-updated', timer);
};

// Terapkan hasil spin manual, dijamin hanya sekali walau dipanggil OBS dan dashboard
const applySpin = async (req, userId, wheelId, spinId) => {
  const wheel = await Wheel.findOneAndUpdate(
    { _id: wheelId, userId, 'lastSpin.id': spinId, 'lastSpin.applied': false },
    { $set: { 'lastSpin.applied': true } },
    { new: true }
  );
  if (!wheel || wheel.type !== 'time' || !wheel.lastSpin.seconds) return false;
  await addTime(req, userId, wheel.lastSpin.seconds);
  return true;
};

// Spin dari donasi: antrean di `pending`, diambil sekali saja ($pull atomik)
const applyPending = async (req, userId, wheelId, spinId) => {
  const wheel = await Wheel.findOneAndUpdate(
    { _id: wheelId, userId, 'pending.id': spinId },
    { $pull: { pending: { id: spinId } } }
  ); // mengembalikan dokumen sebelum diubah
  if (!wheel) return false;
  const spin = wheel.pending.find(p => p.id === spinId);
  if (wheel.type !== 'time' || !spin.seconds) return false;
  await addTime(req, userId, spin.seconds);
  return true;
};

// Dipanggil webhook pembayaran setelah donasi PAID
exports.handleDonationPaid = async (req, userId, amount) => {
  const wheels = await Wheel.find({ userId });
  const user = await User.findById(userId).select('overlayToken').lean();

  for (const wheel of wheels) {
    // hasil lama yang tidak pernah diklaim (OBS tertutup)
    for (const p of wheel.pending.filter(p => Date.now() - p.readyAt.getTime() > STALE_MS)) {
      await applyPending(req, userId, wheel._id, p.id);
    }

    const trigger = wheel.triggers.find(t => t.amount === Number(amount));
    if (!trigger) continue;

    const spins = [];
    for (let n = 0; n < trigger.spins; n++) {
      const index = pick(wheel.items, trigger.mode);
      if (index >= 0) spins.push({ id: crypto.randomUUID(), index, seconds: wheel.items[index].seconds });
    }
    if (!spins.length) continue;

    const readyAt = new Date(Date.now() + spinMs(wheel));
    await Wheel.updateOne(
      { _id: wheel._id },
      { $push: { pending: { $each: spins.map(s => ({ id: s.id, seconds: s.seconds, readyAt })) } } }
    );
    if (user?.overlayToken) {
      const channel = ably.channels.get(user.overlayToken);
      for (const s of spins) await channel.publish('wheel-spin', toPayload(wheel, s.id, s.index));
    }
  }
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

  const payload = toPayload(wheel, spinId, index);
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
  const queued = wheel?.pending?.find(p => p.id === spinId);
  const manual = wheel?.lastSpin?.id === spinId;
  if (!queued && !manual) return res.status(404).json({ message: 'Spin tidak ditemukan' });

  const readyAt = queued ? queued.readyAt.getTime() : wheel.lastSpin.at.getTime() + spinMs(wheel);
  if (Date.now() < readyAt - 500) return res.status(425).json({ message: 'Wheel masih berputar' });

  const apply = queued ? applyPending : applySpin;
  res.json({ applied: await apply(req, user._id, wheel._id, spinId) });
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

// Test donasi ke akun sendiri. Spin tidak disimpan, jadi waktu subathon tidak berubah.
exports.testDonation = wrap(async (req, res) => {
  const amount = Math.floor(Number(req.body.amount));
  if (!(amount >= 1000 && amount <= 10000000)) {
    return res.status(400).json({ message: 'Nominal Rp 1.000 sampai Rp 10.000.000' });
  }
  const user = await User.findById(req.user.id).select('overlayToken').lean();
  if (!user?.overlayToken) return res.status(400).json({ message: 'Akun belum punya overlay token' });

  const setting = await OverlaySetting.findOne({ userId: req.user.id });
  await donationQueue.enqueue(user.overlayToken, {
    donorName: String(req.body.donorName || 'Test Donor').slice(0, 50),
    message: String(req.body.message || '').slice(0, 200),
    amount,
    receivedAt: new Date().toISOString(),
    soundUrl: setting?.getSoundForAmount?.(amount) || setting?.soundUrl || null,
    isTestAlert: true,
  }, getDisplayDuration(amount, setting));

  let spins = 0;
  const channel = ably.channels.get(user.overlayToken);
  for (const wheel of await Wheel.find({ userId: req.user.id })) {
    const trigger = wheel.triggers.find(t => t.amount === amount);
    for (let n = 0; n < (trigger?.spins || 0); n++) {
      const index = pick(wheel.items, trigger.mode);
      if (index < 0) break;
      await channel.publish('wheel-spin', toPayload(wheel, crypto.randomUUID(), index));
      spins++;
    }
  }
  res.json({ spins });
});