// utils/ablyPublish.js
const Ably = require('ably');
const ably = new Ably.Rest(process.env.ABLY_API_KEY);

/**
 * Publish event generik ke channel overlay tertentu.
 * Dipakai untuk event non-donasi seperti 'settings-updated' (dari dashboard
 * saat streamer ganti tema/warna) dan 'song-skip' (tombol skip di dashboard).
 */
async function publishToOverlay(overlayToken, eventName, data = {}) {
  const channel = ably.channels.get(overlayToken);
  await channel.publish(eventName, data);
}

module.exports = { publishToOverlay };