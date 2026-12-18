const { Poll, User } = require('../models');
const Ably = require('ably');
const ably = new Ably.Rest(process.env.ABLY_API_KEY);

// Poll untuk konsumsi publik / realtime: JANGAN sertakan daftar email voter
const toPublic = (poll) => {
  const obj = typeof poll.toObject === 'function' ? poll.toObject() : { ...poll };
  delete obj.voters;
  return obj;
};

// GET — ambil poll milik user (dashboard)
exports.getMyPolls = async (req, res) => {
  try {
    const polls = await Poll.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(20);
    res.json(polls);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST — buat poll baru
exports.create = async (req, res) => {
  try {
    const { question, options, showResults } = req.body;
    if (!question || !options || options.length < 2) {
      return res.status(400).json({ message: 'Minimal 2 opsi' });
    }

    // Tutup semua poll aktif dulu (1 poll aktif per user)
    await Poll.updateMany({ userId: req.user.id, status: 'active' }, { status: 'closed' });

    const poll = await Poll.create({
      userId: req.user.id,
      question,
      options: options.map(text => ({ text, votes: 0 })),
      showResults: showResults !== false,
    });

    _emit(req, req.user.id, 'poll-updated', toPublic(poll));
    res.json(poll);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /:id/close
exports.close = async (req, res) => {
  try {
    const poll = await Poll.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { status: 'closed' },
      { new: true }
    );
    if (!poll) return res.status(404).json({ message: 'Poll tidak ditemukan' });

    _emit(req, req.user.id, 'poll-updated', toPublic(poll));
    res.json(poll);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// PATCH /:id/status — aktifkan atau nonaktifkan poll
exports.setPollStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['active', 'closed'].includes(status)) {
      return res.status(400).json({ message: "status harus 'active' atau 'closed'" });
    }

    // Pastikan poll ini milik user yang login
    const poll = await Poll.findOne({ _id: id, userId: req.user.id });
    if (!poll) return res.status(404).json({ message: 'Poll tidak ditemukan' });

    // Hanya boleh ada SATU poll aktif per streamer
    if (status === 'active') {
      await Poll.updateMany(
        { userId: req.user.id, status: 'active', _id: { $ne: poll._id } },
        { $set: { status: 'closed' } }
      );
    }

    poll.status = status;
    await poll.save();

    // Kabari widget OBS secara realtime
    const payload = status === 'active'
      ? toPublic(poll)
      : { _id: poll._id, status: 'closed' };
    await _emit(req, req.user.id, 'poll-updated', payload);

    res.json({
      message: status === 'active' ? 'Poll diaktifkan' : 'Poll dinonaktifkan',
      poll,
    });
  } catch (err) {
    console.error('[setPollStatus] Error:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// DELETE /:id
exports.remove = async (req, res) => {
  try {
    await Poll.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
    res.json({ message: 'Poll dihapus' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET publik by username — untuk halaman donasi / voting
exports.getActive = async (req, res) => {
  try {
    const user = await User.findOne({ username: req.params.username }).lean();
    if (!user) return res.status(404).json({ message: 'User tidak ditemukan' });

    const poll = await Poll.findOne({ userId: user._id, status: 'active' })
      .select('-voters') // jangan bocorkan email voter ke publik
      .lean();
    res.json(poll || null);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST publik /:id/vote — vote gratis (1 email 1 vote)
exports.vote = async (req, res) => {
  try {
    const { optionId, email } = req.body;
    if (!email || !optionId) return res.status(400).json({ message: 'email dan optionId wajib diisi' });

    const poll = await Poll.findById(req.params.id);
    if (!poll) return res.status(404).json({ message: 'Poll tidak ditemukan' });
    if (poll.status === 'closed') return res.status(400).json({ message: 'Poll sudah ditutup' });

    // Cek 1 email 1 vote
    if (poll.voters.includes(email.toLowerCase())) {
      return res.status(400).json({ message: 'Kamu sudah voting sebelumnya' });
    }

    const option = poll.options.id(optionId);
    if (!option) return res.status(400).json({ message: 'Opsi tidak valid' });

    option.votes += 1;
    poll.voters.push(email.toLowerCase());
    await poll.save();

    _emit_by_userid(req, poll.userId, 'poll-updated', toPublic(poll));
    res.json({ message: 'Vote berhasil!', poll: toPublic(poll) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET widget OBS by token
exports.getPublicByToken = async (req, res) => {
  try {
    const user = await User.findOne({ overlayToken: req.params.token }).lean();
    if (!user) return res.status(404).json({ message: 'Not found' });

    const poll = await Poll.findOne({ userId: user._id, status: 'active' })
      .select('-voters')
      .lean();
    res.json(poll || null);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const _emit = async (req, userId, event, data) => {
  try {
    const u = await User.findById(userId);
    if (u?.overlayToken) {
      const channel = ably.channels.get(u.overlayToken);
      await channel.publish(event, data);
    }
  } catch (err) {
    console.error('[Ably] Gagal publish', event, err.message);
  }
};

const _emit_by_userid = (req, userId, event, data) => _emit(req, userId, event, data);