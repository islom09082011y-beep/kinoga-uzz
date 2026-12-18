import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import jwt from 'jsonwebtoken';
import { verifyMedia } from './services/media.js';
import User from './models/User.js';
import { UPLOAD_DIR } from './config/paths.js';
import { serveBlob } from './services/files.js';
import { startKeepAlive } from './services/keepAlive.js';
import { cleanupTmp } from './controllers/uploads.js';
import routes from './routes/index.js';
import { connectDB } from './config/db.js';
import { apiLimiter } from './middleware/security.js';
import { notFound, errorHandler } from './middleware/error.js';
import { startLicenseJob } from './services/licenseService.js';
import { startBot, startTelegramJobs } from './services/telegram.js';
import { backfillCodes } from './services/codes.js';

for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'MONGO_URI']) {
  if (!process.env[k]) { console.error(`❌ .env faylida ${k} yo‘q`); process.exit(1); }
}
process.on('unhandledRejection', (e) => console.error('Kutilmagan xato:', e?.message || e));
process.on('uncaughtException', (e) => console.error('Kutilmagan xato:', e?.message || e));
const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: (process.env.CLIENT_URL || 'http://localhost:5173').split(','), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
// Yuklangan videolar: faqat imzolangan (vaqtinchalik) havola yoki xodim (direktor/admin) kira oladi
app.use('/uploads/videos', async (req, res, next) => {
  if (verifyMedia(path.basename(req.path), req.query.exp, req.query.sig)) return next();
  try { if (['director', 'admin'].includes(jwt.verify(req.cookies?.access_token, process.env.JWT_ACCESS_SECRET).role)) return next(); } catch { /* access token yo'q yoki eskirgan */ }
  try { // eskirgan bo'lsa, refresh token (7 kun) bilan xodimligi tekshiriladi — panelda video ko'rish 15 daqiqada uzilmaydi
    const p = jwt.verify(req.cookies?.refresh_token, process.env.JWT_REFRESH_SECRET);
    const u = await User.findById(p.id).select('role status tokenVersion');
    if (u && u.status === 'active' && u.tokenVersion === p.v && ['director', 'admin'].includes(u.role)) return next();
  } catch { /* refresh token yo'q */ }
  res.status(403).json({ message: 'Video havolasi yaroqsiz yoki muddati tugagan' });
});
app.use('/uploads', express.static(UPLOAD_DIR));
app.get('/uploads/:name', serveBlob); // rasm/avatar/PDF — bazadan
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api', apiLimiter, routes);
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
connectDB().then(async () => {
  await backfillCodes();
  console.log(`📁 Yuklangan fayllar papkasi: ${UPLOAD_DIR}`);
  cleanupTmp().catch(() => {}); setInterval(() => cleanupTmp().catch(() => {}), 3600_000);
  startKeepAlive();
  if (process.env.RENDER && !/^\/var\/data/.test(UPLOAD_DIR) && process.env.STORAGE_PERSISTENT !== 'true') console.warn('⚠️ Render: yuklangan VIDEO fayllar doimiy diskda emas va qayta ishga tushganda yo‘qoladi. README → “Render’da joylash” bo‘limiga qarang (Persistent Disk + UPLOAD_DIR=/var/data/uploads).');
  startLicenseJob();
  startTelegramJobs().catch((e) => console.error('Telegram:', e.message));
  startBot().catch((e) => console.error('Bot:', e.message));
  const server = app.listen(PORT, () => console.log(`🚀 Server: http://localhost:${PORT}`));
  server.requestTimeout = 0; // katta video yuklashlar uzilmasin
  server.headersTimeout = 65_000;
}).catch((e) => { console.error('❌ MongoDB ulanmadi:', e.message); process.exit(1); });
