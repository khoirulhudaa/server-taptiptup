const { User } = require('../models');
const TIMEOUT = 90_000; // samakan dengan router stream
require('dotenv').config();

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;

const getChannelIdFromUrl = (url) => {
  if (!url) return null;
  const match = url.match(/(?:channel\/|c\/|user\/|@)([^/?&]+)/);
  return match ? match[1] : null;
};

exports.getPublicStreamers = async (req, res) => {
  try {
    const users = await User.find({
      obsLiveAt: { $gte: new Date(Date.now() - TIMEOUT) },
      isActive: { $ne: false },
    })
      .select('username youtube profilePicture bio donateIntro')
      .lean();

    const streamers = users.map((user) => ({
      id: user._id,
      username: user.username,
      youtubeUrl: user.youtube || '',
      profilePicture: user.profilePicture || '/default-avatar.png',
      bio: user.bio || '',
      donateIntro: user.donateIntro,
      isLive: true,
      liveVideoId: null,
      thumbnail: null,
    }));

    res.json({ success: true, streamers, totalLive: streamers.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Gagal mengambil data streamer' });
  }
};