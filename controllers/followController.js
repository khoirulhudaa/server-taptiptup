// controllers/followController.js
const { Follow, User } = require('../models');
const mongoose = require('mongoose');

const toInt = (v, def) => Math.max(1, parseInt(v, 10) || def);

// tambahkan isFollowing & followersCount ke daftar user
const withFollowInfo = async (users, myId) => {
  const ids = users.map(u => u._id);
  const [mine, counts] = await Promise.all([
    Follow.find({ follower: myId, following: { $in: ids } }).select('following').lean(),
    Follow.aggregate([
      { $match: { following: { $in: ids } } },
      { $group: { _id: '$following', count: { $sum: 1 } } },
    ]),
  ]);
  const followed = new Set(mine.map(f => String(f.following)));
  const countMap = new Map(counts.map(c => [String(c._id), c.count]));

  return users.map(u => ({
    ...u,
    isFollowing: followed.has(String(u._id)),
    followersCount: countMap.get(String(u._id)) || 0,
  }));
};

const listFollow = async (req, res, matchField, userField) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'ID tidak valid' });

    const page = toInt(req.query.page, 1);
    const limit = Math.min(toInt(req.query.limit, 10), 50);

    const [data] = await Follow.aggregate([
      { $match: { [matchField]: new mongoose.Types.ObjectId(userId) } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $lookup: { from: User.collection.name, localField: userField, foreignField: '_id', as: 'user' } },
      { $unwind: '$user' }, // akun yang sudah dihapus otomatis terbuang
      { $facet: {
        rows: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $replaceRoot: { newRoot: '$user' } },
          { $project: { username: 1, profilePicture: 1 } },
        ],
        total: [{ $count: 'n' }],
      } },
    ]);

    const total = data.total[0]?.n || 0;
    res.json({
      users: await withFollowInfo(data.rows, req.user.id),
      pagination: { total, page, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    res.status(500).json({ message: 'Server Error', error: err.message });
  }
};

// ── Toggle Follow/Unfollow ────────────────────────────────────────────────────
exports.toggleFollow = async (req, res) => {
  try {
    const followerId  = req.user.id;
    const followingId = req.params.userId;

    if (followerId === followingId) {
      return res.status(400).json({ message: 'Tidak bisa follow diri sendiri' });
    }

    const target = await User.findById(followingId).select('username').lean();
    if (!target) return res.status(404).json({ message: 'User tidak ditemukan' });

    const existing = await Follow.findOne({ follower: followerId, following: followingId });

    if (existing) {
      await Follow.deleteOne({ _id: existing._id });
      return res.json({ following: false, message: `Unfollow @${target.username}` });
    }

    await Follow.create({ follower: followerId, following: followingId });
    return res.json({ following: true, message: `Mengikuti @${target.username}` });

  } catch (err) {
    res.status(500).json({ message: 'Server Error', error: err.message });
  }
};

exports.getFollowers = (req, res) => listFollow(req, res, 'following', 'follower');
exports.getFollowing = (req, res) => listFollow(req, res, 'follower', 'following');

// ── Stats + status follow untuk user yang login ───────────────────────────────
exports.getFollowStats = async (req, res) => {
  try {
    const { userId } = req.params;
    const myId = req.user?.id;

    const [followersCount, followingCount, isFollowing] = await Promise.all([
      Follow.countDocuments({ following: userId }),
      Follow.countDocuments({ follower: userId }),
      myId && myId !== userId
        ? Follow.exists({ follower: myId, following: userId })
        : Promise.resolve(null),
    ]);

    res.json({ followersCount, followingCount, isFollowing: !!isFollowing });
  } catch (err) {
    res.status(500).json({ message: 'Server Error', error: err.message });
  }
};

// ── Discover: daftar semua streamer + status follow ───────────────────────────
exports.discoverStreamers = async (req, res) => {
  try {
    const myId = req.user.id;
    const page = toInt(req.query.page, 1);
    const limit = Math.min(toInt(req.query.limit, 10), 50);
    const skip = (page - 1) * limit;
    const search = String(req.query.search || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
 
    const searchQuery = {
      _id:      { $ne: myId },
      isActive: { $ne: false }, // ← filter user nonaktif
      ...(search ? { username: { $regex: search, $options: 'i' } } : {}),
    };
 
    const [users, total] = await Promise.all([
      User.find(searchQuery)
        .select('username profilePicture createdAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      User.countDocuments(searchQuery),
    ]);
 
    const myFollowing = await Follow.find({ follower: myId }).select('following').lean();
    const followingSet = new Set(myFollowing.map((f) => f.following.toString()));
 
    const userIds = users.map((u) => u._id);
    const followerCounts = await Follow.aggregate([
      { $match: { following: { $in: userIds } } },
      { $group: { _id: '$following', count: { $sum: 1 } } },
    ]);
    const countMap = {};
    followerCounts.forEach((f) => { countMap[f._id.toString()] = f.count; });
 
    const result = users.map((u) => ({
      ...u,
      isFollowing:    followingSet.has(u._id.toString()),
      followersCount: countMap[u._id.toString()] || 0,
    }));
 
    res.json({
      users: result,
      pagination: { total, page: Number(page), totalPages: Math.ceil(total / Number(limit)) },
    });
  } catch (err) {
    res.status(500).json({ message: 'Server Error', error: err.message });
  }
};