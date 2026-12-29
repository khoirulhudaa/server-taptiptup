require('dotenv').config();
const { notifyWithdrawal } = require('./utils/discordWithdrawalNotification');

notifyWithdrawal('REQUEST', {
  userId: { username: 'tes' },
  amount: 20000,
  paymentMethod: 'BANK',
  channelCode: 'BCA',
  accountNumber: '123456',
  accountName: 'Tes',
  midtransReference: 'tes-001',
}).then(() => console.log('selesai'));