const express = require('express');
const cors = require('cors');
const path = require('path');
const os = require('os');
const connectDB = require('./config/database');
const { initTelegram } = require('./config/telegram');
const updateAvailableBalance = require('./cron/updateAvailableBalance');

const app = express();
app.use(cors());
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf.toString(); // wajib untuk verifyDokuSignature
  }
}));

// ==================== STATIC FILES ====================
const publicPath = path.join(__dirname, 'public');

app.use('/uploads', express.static(path.join(publicPath, 'uploads'), {
  maxAge: '1d',
  setHeaders: (res, filePath) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp'
    };
    if (mimeTypes[ext]) res.set('Content-Type', mimeTypes[ext]);
    res.set('Cache-Control', 'public, max-age=86400');
  }
}));

app.use('/temp-uploads', express.static(path.join(os.tmpdir(), 'temp-uploads')));
app.use(express.static(publicPath));

// ==================== ROUTES ====================
const overlayRoutes         = require('./routers/overlayRouter');
const overlayRealtimeRoutes = require('./routers/overlayRealtimeRouter'); // ably-token + pending-queue
const midtransRoutes        = require('./routers/midtransRouter');
const authRoutes            = require('./routers/authRouter');
const donationRoutes        = require('./routers/donationRouter');
const followRoutes          = require('./routers/followRouter');
const milestoneRoutes       = require('./routers/milestoneRouter');
const bannedWordRoutes      = require('./routers/bannedWordRouter');
const widgetRoutes          = require('./routers/widgetRouter');
const subathonRoutes        = require('./routers/subathonRouter');
const pollRoutes            = require('./routers/pollRouter');
const superAdminRoutes      = require('./routers/superAdminRouter');
const testAlertRoutes       = require('./routers/testAlertRouter');
const voiceRoutes           = require('./routers/voiceRouter');
const waRoutes              = require('./routers/waRouter');
const suggestionRoutes      = require('./routers/suggestionRouter');
const youtubeCheckRoutes    = require('./routers/youtubeCheck');
const streamerRoutes        = require('./routers/streamerRouter');
const announcementRoutes    = require('./routers/announcementRouter');
const transferRoutes        = require('./routers/transferRouter');
const maintenanceRoutes     = require('./routers/maintenanceRouter');
const ghostTemplateRoutes = require('./routers/ghostTemplateRouter');
const streamerManageRoutes  = require('./routers/streamerManagerRouter');
const disbursementRouter    = require('./routers/disbursementRouter');
const dokuPaymentRouter     = require('./routers/dokuPaymentRouter');
const marqueeRoutes         = require('./routers/marqueeRouter');
const streamRoutes = require('./routers/streamRouter');
const ipBlacklistRoutes     = require('./routers/ipBlacklistRoute');
const dcAPI     = require('./routers/integrationRouter');
const wheelRoutes = require('./routers/wheelRouter');
const feeRoutes = require('./routers/feeRouter');
const reportRoutes = require('./routers/reportRouter');

app.get('/testing', (req, res) => {
  res.json({ status: 'OK', message: 'Server is running!', node_env: process.env.NODE_ENV });
});
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/wa', waRoutes);
app.use('/api/suggestions', suggestionRoutes);
app.use('/api/midtrans', midtransRoutes);
app.use('/api/marquee', marqueeRoutes);
app.use('/api/ip-blacklist', ipBlacklistRoutes);
app.use('/api/disbursement', disbursementRouter);
app.use('/api/doku-payment', dokuPaymentRouter);
app.use('/api/wheels', wheelRoutes);
app.use('/api/youtube-check', youtubeCheckRoutes);
app.use('/api/overlay', overlayRoutes);
app.use('/api/overlay', overlayRealtimeRoutes); // GET /ably-token, GET /pending-queue/:token
app.use('/api/auth', authRoutes);
app.use('/api/integrations', dcAPI);
app.use('/api/superadmin', superAdminRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/transfer', transferRoutes);
app.use('/api/follows', followRoutes);
app.use('/api/streamer-manage', streamerManageRoutes);
app.use('/api/milestones', milestoneRoutes);
app.use('/api/banned-words', bannedWordRoutes);
app.use('/api/donations', donationRoutes);
app.use('/api/streamers', streamerRoutes);
app.use('/api/stream', streamRoutes);
app.use('/widget', widgetRoutes);
app.use('/api/fee', feeRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/ghost-templates', ghostTemplateRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/subathon', subathonRoutes);
app.use('/api/polls', pollRoutes);
app.use('/api/test-alert', testAlertRoutes);

// ==================== CRON ENDPOINT (pengganti setInterval) ====================
// Dipanggil oleh Vercel Cron / cron-job.org tiap menit, BUKAN setInterval,
// karena setInterval tidak bisa hidup terus di serverless.
app.get('/api/cron/update-balance', async (req, res) => {
  // Opsional tapi disarankan: verifikasi request datang dari cron, bukan publik.
  const secret = req.headers['x-cron-secret'];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    await updateAvailableBalance();
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('[Cron] Failed balance update:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ==================== START ====================
// Untuk serverless: setiap invocation connect ke DB (Mongoose reuse connection otomatis
// kalau connectDB() sudah pakai caching pattern — pastikan config/database.js begitu).
connectDB().then(() => {
  initTelegram();

  if (process.env.VERCEL !== '1') {
    const PORT = process.env.PORT || 5101;
    app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
  }
}).catch(err => {
  console.error('❌ Database connection failed:', err);
  if (process.env.VERCEL !== '1') process.exit(1);
});

module.exports = app;