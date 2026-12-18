import path from 'path';
import fs from 'fs';
import multer from 'multer';
import crypto from 'crypto';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Season from '../models/Season.js';
import Episode from '../models/Episode.js';
import Genre from '../models/Genre.js';
import Review from '../models/Review.js';
import License from '../models/License.js';
import SupportTicket from '../models/SupportTicket.js';
import { crud } from './crud.js';
import { ApiError, asyncHandler } from '../utils/helpers.js';
import { hasValidLicense } from '../services/licenseService.js';
import { codeTaken, slugify } from '../services/codes.js';
import { UPLOAD_DIR, VIDEO_DIR } from '../config/paths.js';
import { saveBlob } from '../services/files.js';
import Comment from '../models/Comment.js';
import Collection from '../models/Collection.js';
import { logActivity } from '../services/activity.js';

// Nashr qilish uchun amaldagi litsenziya shart. Formaning o'zida "huquq egasi" yozilsa, litsenziya avtomatik yaratiladi.
const QUICK = ['licenseOwner', 'licenseUntil', 'licenseConfirm'];
const parseQuick = (data) => {
  const q = { owner: String(data.licenseOwner || '').trim(), until: String(data.licenseUntil || '').trim(), confirm: data.licenseConfirm === true || data.licenseConfirm === 'true' };
  for (const k of QUICK) delete data[k];
  return q;
};
const publishGuard = (kind) => async (data, existing, req) => {
  const q = parseQuick(data);
  if (data.status !== 'published') return;
  if (existing && (await hasValidLicense(kind, existing._id))) return;
  if (!q.owner || !q.confirm) throw new ApiError(400, 'Nashr qilish uchun “Huquq egasi” ni yozing va “Tarqatish huquqi menda bor” katakchasini belgilang (yoki Litsenziyalar bo‘limida litsenziya qo‘shing)');
  let end = new Date('2099-12-31');
  if (q.until) {
    end = new Date(q.until);
    if (Number.isNaN(end.getTime()) || end <= new Date()) throw new ApiError(400, 'Litsenziya tugash sanasi kelajakda bo‘lishi kerak (muddatsiz uchun bo‘sh qoldiring)');
  }
  const lic = { kind, owner: q.owner, startDate: new Date(Date.now() - 60000), endDate: end, territories: ['UZ'], commercialUse: true, status: 'active' };
  if (existing) await createQuickLicense(lic, existing._id, req);
  else req._quickLicense = lic; // yangi kino: saqlangandan so'ng yaratiladi
};
async function createQuickLicense(lic, contentId, req) {
  const l = await License.create({ ...lic, content: contentId });
  await logActivity(req, 'create', 'Litsenziya', l._id, `Tezkor litsenziya: ${l.owner}${l.endDate.getFullYear() === 2099 ? ' (muddatsiz)' : ''}`);
}
const quickAfter = async (d, req) => { if (req._quickLicense) { await createQuickLicense(req._quickLicense, d._id, req); req._quickLicense = null; } };

// Telegram bot kodi: qo'lda berilsa tekshiriladi, bo'sh bo'lsa avtomatik beriladi
const codeGuard = async (data, existing) => {
  if ('code' in data && (data.code === '' || data.code === null)) delete data.code;
  if (data.code !== undefined) {
    data.code = Number(data.code);
    if (!Number.isInteger(data.code) || data.code < 1) throw new ApiError(400, 'Kod musbat butun son bo‘lishi kerak');
    if (await codeTaken(data.code, existing?._id)) throw new ApiError(409, `Kod ${data.code} band, boshqa kod tanlang`);
  }
};
const checkVideoUrl = (data) => {
  if (data.trailer && !/^(https?:\/\/\S+|\/uploads\/trailers\/[\w.-]+)$/i.test(data.trailer)) throw new ApiError(400, 'Treyler: qisqa video yuklang yoki to‘g‘ri havola (YouTube/mp4) kiriting');
  if (data.videoUrl && !/^(https?:\/\/\S+|\/uploads\/videos\/[\w.-]+)$/i.test(data.videoUrl)) throw new ApiError(400, 'Video manbasi to‘g‘ri link (http/https) yoki yuklangan fayl bo‘lishi kerak');
};
const guard = (kind) => async (data, existing, req) => { checkVideoUrl(data); await codeGuard(data, existing); await publishGuard(kind)(data, existing, req); };

const TG_OMIT = ['telegramFileId', 'telegramReady', 'telegramState', 'telegramError', 'telegramTries'];
// Video almashsa, Telegramdagi eski nusxa yaroqsiz bo'ladi
const resetTg = (data, existing) => { if (data.videoUrl !== undefined && existing && data.videoUrl !== existing.videoUrl) Object.assign(data, { telegramFileId: '', telegramReady: false, telegramState: '', telegramError: '', telegramTries: 0 }); };
// Yuklangan video avtomatik Telegram botga saqlanadi (orqa fonda)
const tgAfter = (Model) => async (d) => {
  if (!telegramEnabled() || !d.videoUrl?.startsWith('/uploads/videos/') || d.telegramReady) return;
  await Model.updateOne({ _id: d._id }, { telegramState: 'sending', telegramError: '', telegramTries: 0 });
  d.telegramState = 'sending';
  pushVideoToTelegram(Model, d._id); // orqa fonda; holat jadvalda ko'rinadi
};

export const movies = crud(Movie, { entity: 'Film', search: ['title'], filters: ['status', 'category', 'isPremium'], populate: 'genres', omit: TG_OMIT, beforeSave: async (d, e, r) => { await guard('Movie')(d, e, r); resetTg(d, e); }, afterSave: async (d, r) => { await quickAfter(d, r); await tgAfter(Movie)(d); }, afterRemove: (d) => License.deleteMany({ content: d._id }) });
export const series = crud(Series, {
  entity: 'Serial', search: ['title'], filters: ['status', 'category', 'isPremium'], populate: 'genres', beforeSave: guard('Series'), afterSave: quickAfter,
  afterRemove: async (d) => { await Season.deleteMany({ series: d._id }); await Episode.deleteMany({ series: d._id }); await License.deleteMany({ content: d._id }); },
});
export const seasons = crud(Season, {
  entity: 'Mavsum', filters: ['series'], sort: 'number', populate: { path: 'series', select: 'title' }, label: (d) => `Mavsum ${d.number}`,
  afterRemove: (d) => Episode.deleteMany({ season: d._id }),
});
export const episodes = crud(Episode, {
  entity: 'Qism', filters: ['series', 'season'], sort: 'number', omit: TG_OMIT, afterSave: tgAfter(Episode), label: (d) => `${d.number}-qism ${d.title || ''}`,
  beforeSave: async (data, existing) => {
    checkVideoUrl(data);
    const sid = data.season ?? existing?.season;
    const s = await Season.findById(sid);
    if (!s) throw new ApiError(400, 'Mavsum topilmadi');
    data.series = s.series;
    resetTg(data, existing);
  },
});
export const genres = crud(Genre, { entity: 'Janr', search: ['name'], sort: 'name', afterRemove: async (d) => { await Movie.updateMany({}, { $pull: { genres: d._id } }); await Series.updateMany({}, { $pull: { genres: d._id } }); } });
export const reviews = crud(Review, { entity: 'Izoh', filters: ['hidden', 'reported', 'kind'], pick: ['hidden', 'reported'], populate: [{ path: 'user', select: 'name email' }, { path: 'target', select: 'title' }], label: (d) => d.comment?.slice(0, 40) || 'reyting' });
export const licenses = crud(License, {
  entity: 'Litsenziya', filters: ['status', 'kind'], search: ['owner'], populate: { path: 'content', select: 'title' }, label: (d) => d.owner,
  beforeSave: async (data) => {
    if (data.territories && typeof data.territories === 'string') data.territories = data.territories.split(',').map((s) => s.trim()).filter(Boolean);
  },
});
export const tickets = crud(SupportTicket, { entity: 'Murojaat', filters: ['status'], search: ['subject'], pick: ['status'], populate: { path: 'user', select: 'name email' }, label: (d) => d.subject });

export const replyTicket = asyncHandler(async (req, res) => {
  const t = await SupportTicket.findById(req.params.id);
  if (!t) throw new ApiError(404, 'Murojaat topilmadi');
  if (!req.body.message?.trim()) throw new ApiError(400, 'Javob matni majburiy');
  t.replies.push({ by: req.user._id, byName: req.user.name, message: req.body.message.trim() });
  t.status = 'answered';
  await t.save();
  await logActivity(req, 'reply', 'Murojaat', t._id, `Javob berildi: ${t.subject}`);
  res.json(await t.populate({ path: 'user', select: 'name email' }));
});

// Review o'zgarganda reytingni qayta hisoblash
export async function recalcRating(kind, id) {
  const M = kind === 'Series' ? Series : Movie;
  const rows = await Review.find({ kind, target: id, hidden: false }).select('rating').lean();
  const n = rows.length;
  await M.updateOne({ _id: id }, { ratingAvg: n ? Math.round((rows.reduce((a, r) => a + r.rating, 0) / n) * 10) / 10 : 0, ratingCount: n });
}
export const updateReview = asyncHandler(async (req, res) => {
  const r = await Review.findById(req.params.id);
  if (!r) throw new ApiError(404, 'Topilmadi');
  for (const k of ['hidden', 'reported']) if (k in req.body) r[k] = !!req.body[k];
  await r.save();
  await recalcRating(r.kind, r.target);
  await logActivity(req, 'update', 'Izoh', r._id, r.hidden ? 'Izoh yashirildi' : 'Izoh ko‘rsatildi');
  res.json(await r.populate([{ path: 'user', select: 'name email' }, { path: 'target', select: 'title' }]));
});

// Fayl yuklash (poster, banner, logo, litsenziya hujjati)
const dir = UPLOAD_DIR;
const ALLOWED = ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.vtt', '.svg'];
export const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => (ALLOWED.includes(path.extname(f.originalname).toLowerCase()) ? cb(null, true) : cb(new ApiError(400, 'Faqat rasm, PDF yoki VTT fayllar ruxsat etiladi'))),
}).single('file');
export const uploadDone = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Fayl tanlanmadi');
  res.json({ url: await saveBlob(req.file.buffer, path.extname(req.file.originalname)) });
});

// Fayllar saqlanishi haqida ma'lumot: Render bepul tarifida disk doimiy emas (video yo'qolishi mumkin)
export const storageInfo = asyncHandler(async (_req, res) => {
  const onRender = !!process.env.RENDER;
  const persistent = !onRender || /^\/var\/data/.test(UPLOAD_DIR) || process.env.STORAGE_PERSISTENT === 'true';
  res.json({ onRender, persistent, dir: UPLOAD_DIR, keepAlive: !!(process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL) });
});

export const adminDashboard = asyncHandler(async (_req, res) => {
  const soon = new Date(Date.now() + 14 * 864e5);
  const [m, s, g, newTickets, expiring, reported, recent] = await Promise.all([
    Movie.countDocuments(), Series.countDocuments(), Genre.countDocuments(),
    SupportTicket.countDocuments({ status: 'new' }),
    License.find({ status: 'active', endDate: { $lte: soon } }).populate('content', 'title').sort('endDate').limit(5),
    Review.countDocuments({ reported: true, hidden: false }),
    SupportTicket.find({ status: { $in: ['new', 'in_progress'] } }).populate('user', 'name').sort('-createdAt').limit(5),
  ]);
  res.json({ movies: m, series: s, genres: g, newTickets, reported, expiring, recent });
});

// ---- Video yuklash (litsenziyalangan fayllar) ----
const vdir = VIDEO_DIR;
const VIDEO_EXT = ['.mp4', '.webm', '.mkv', '.mov', '.m4v'];
export const videoUploader = multer({
  storage: multer.diskStorage({ destination: vdir, filename: (_r, f, cb) => cb(null, crypto.randomBytes(14).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: +process.env.MAX_VIDEO_MB > 0 ? { fileSize: +process.env.MAX_VIDEO_MB * 1024 * 1024 } : {},
  fileFilter: (_r, f, cb) => (VIDEO_EXT.includes(path.extname(f.originalname).toLowerCase()) ? cb(null, true) : cb(new ApiError(400, 'Faqat mp4, webm, mkv, mov video ruxsat etiladi'))),
}).single('file');
export const videoDone = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Video tanlanmadi');
  await logActivity(req, 'upload', 'Video', req.file.filename, `Video yuklandi: ${req.file.originalname} (${Math.round(req.file.size / 1048576)} MB)`);
  res.json({ url: `/uploads/videos/${req.file.filename}`, size: req.file.size });
});

// ---- Telegram bot (foydalanuvchilar uchun). Hammasi paneldan boshqariladi ----
import { telegramEnabled, tgStatusInfo, sendTestToStorage, pushVideoToTelegram } from '../services/telegram.js';
export const tgStatus = asyncHandler(async (_req, res) => res.json(await tgStatusInfo()));
export const tgTest = asyncHandler(async (_req, res) => { await sendTestToStorage(); res.json({ ok: true }); });
const pushFor = (Model) => asyncHandler(async (req, res) => {
  const d = await Model.findById(req.params.id).select('videoUrl');
  if (!d) throw new ApiError(404, 'Topilmadi');
  if (!telegramEnabled()) throw new ApiError(400, 'Bot sozlanmagan: backend/.env ga TELEGRAM_BOT_TOKEN yozing');
  if (!d.videoUrl?.startsWith('/uploads/videos/')) throw new ApiError(400, 'Botga faqat o‘zingiz yuklagan video fayl yuboriladi (link emas)');
  await Model.updateOne({ _id: d._id }, { telegramState: 'sending', telegramReady: false, telegramError: '', telegramTries: 0 });
  pushVideoToTelegram(Model, d._id);
  res.json({ ok: true });
});
export const pushMovie = pushFor(Movie);
export const pushEpisode = pushFor(Episode);

// ---- Foydalanuvchi izohlari (moderatsiya) ----
export const comments = crud(Comment, { entity: 'Izoh', filters: ['hidden', 'reported', 'kind'], pick: ['hidden', 'reported'], populate: [{ path: 'user', select: 'name email' }, { path: 'target', select: 'title' }], label: (d) => d.text?.slice(0, 40) });
export const updateComment = asyncHandler(async (req, res) => {
  const c = await Comment.findById(req.params.id);
  if (!c) throw new ApiError(404, 'Izoh topilmadi');
  for (const k of ['hidden', 'reported']) if (k in req.body) c[k] = !!req.body[k];
  await c.save();
  await logActivity(req, 'update', 'Izoh', c._id, c.hidden ? 'Izoh yashirildi' : 'Izoh ko‘rsatildi');
  res.json(await c.populate([{ path: 'user', select: 'name email' }, { path: 'target', select: 'title' }]));
});

// ---- Kolleksiyalar (saytdagi "Kolleksiyalar" bo'limi) ----
export const collectionsCrud = crud(Collection, {
  entity: 'Kolleksiya', search: ['title'], filters: ['published'], label: (d) => d.title,
  beforeSave: async (data, existing) => {
    if (data.filmSlugs !== undefined) data.filmSlugs = [...new Set((Array.isArray(data.filmSlugs) ? data.filmSlugs : []).map(String).filter(Boolean))];
    if (!existing?.slug) {
      const base = slugify(data.title ?? existing?.title ?? 'kolleksiya');
      let slug = base;
      for (let i = 2; await Collection.exists({ slug, ...(existing ? { _id: { $ne: existing._id } } : {}) }); i++) slug = `${base}-${i}`;
      data.slug = slug;
    }
  },
});
