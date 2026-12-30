const Ably = require('ably');
const { OverlaySetting, User } = require('../models');

const ably = new Ably.Rest(process.env.ABLY_API_KEY);
const FIELD = { alert: 'alertPaused', mediashare: 'mediasharePaused' };

// Status pause disimpan di slot A supaya tetap berlaku walau OBS di-refresh
exports.getControl = async (req, res) => {
  try {
    const s = await OverlaySetting.findOne({ userId: req.user.id, slot: 'A' }).lean();
    res.json({ alert: !!s?.alertPaused, mediashare: !!s?.mediasharePaused });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.setControl = async (req, res) => {
  try {
    const { target, paused } = req.body;
    if (!Object.hasOwn(FIELD, target) || typeof paused !== 'boolean') {
      return res.status(400).json({ message: 'target/paused tidak valid' });
    }
    await OverlaySetting.updateOne(
      { userId: req.user.id, slot: 'A' },
      { $set: { [FIELD[target]]: paused } },
      { upsert: true, setDefaultsOnInsert: true }
    );
    const user = await User.findById(req.user.id).select('overlayToken').lean();
    if (user?.overlayToken) {
      await ably.channels.get(user.overlayToken).publish('overlay-control', { target, paused });
    }
    res.json({ target, paused });
  } catch (err) {
    console.error('[overlay-control]', err);
    res.status(500).json({ message: 'Server error' });
  }
};