require('dotenv').config();
const { notifyWithdrawal } = require('./utils/discordWithdrawalNotification');

const wd = {
  userId: { username: 'tes' },
  amount: 20000,
  channelCode: 'BCA',
  accountNumber: '123456',
  accountName: 'Tes',
};

(async () => {
  for (const type of ['REQUEST', 'ACCEPT', 'REJECT']) {
    await notifyWithdrawal(type, wd);
  }
})();