const { postToDiscord } = require('./utils/discordWebhook');

require('dotenv').config();

postToDiscord(process.env.DISCORD_WD_WEBHOOK_URL, { content: 'Tes notif WD' })
  .then(() => console.log('BERHASIL'))
  .catch((e) => console.log(e.response?.status, e.response?.data || e.message));