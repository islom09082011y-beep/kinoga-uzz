import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Season from '../models/Season.js';
import Episode from '../models/Episode.js';
import Review from '../models/Review.js';
import Comment from '../models/Comment.js';
import Reaction from '../models/Reaction.js';
import WatchHistory from '../models/WatchHistory.js';
import WatchProgress from '../models/WatchProgress.js';
import View from '../models/View.js';
import User from '../models/User.js';
import Collection from '../models/Collection.js';
import SupportTicket from '../models/SupportTicket.js';
import { ApiError, asyncHandler, clearAuthCookies } from '../utils/helpers.js';
import { UPLOAD_DIR } from '../config/paths.js';
import { allFilms } from '../services/filmMapper.js';
import { signMedia } from '../services/media.js';
import { recalcRating } from './admin.js';
import { logActivity } from '../services/activity.js';

const M = (kind) => (kind === 'Series' ? Series : Movie);
const premiumNow = (u) => ['director', 'admin'].includes(u.role) || (u.isPremium && (!u.premiumUntil || u.premiumUntil > new Date()));

/** slug bo'yicha nashr qilingan kontent (film yoki serial) */
async function bySlug(slug, select = '') {
  if (!slug) throw new ApiError(400, 'Kontent ko‘rsatilmagan');
  let d = await Movie.findOne({ slug, status: 'published' }).select(select);
  if (d) return { kind: 'Movie', doc: d };
  d = await Series.findOne({ slug, status: 'published' }).select(select);
  if (d) return { kind: 'Series', doc: d };
  throw new ApiError(404, 'Kontent topilmadi yoki tomoshadan chiqarilgan');
}
async function slugMap(items) {
  const map = new Map();
  for (const kind of ['Movie', 'Series']) {
    const ids = [...new Set(items.filter((i) => i.kind === kind).map((i) => String(i.id)))];
    if (!ids.length) continue;
    for (const d of await M(kind).find({ _id: { $in: ids } }).select('slug').lean()) map.set(`${kind}:${d._id}`, d.slug);
  }
  return map;
}

/* ---------- Ommaviy ---------- */
export const films = asyncHandler(async (_req, res) => res.json(await allFilms()));
export const collections = asyncHandler(async (_req, res) => {
  const list = await Collection.find({ published: true }).sort('-createdAt').lean();
  res.json(list.map((c) => ({ slug: c.slug, title: c.title, description: c.description, eyebrow: c.eyebrow || undefined, icon: c.icon, updatedAt: c.updatedAt, filmSlugs: c.filmSlugs })));
});
const commentJson = (c) => ({ id: String(c._id), name: c.user?.name || 'Foydalanuvchi', avatar: c.user?.avatar || '', uid: String(c.user?._id || c.user), text: c.text, at: new Date(c.createdAt).getTime(), edited: c.edited });
export const commentsOf = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.params.slug, '_id');
  const list = await Comment.find({ kind, target: doc._id, hidden: false }).populate('user', 'name avatar').sort('-createdAt').limit(300);
  res.json(list.map(commentJson));
});
const FORMS = { report: 'Xatolik', contact: 'Aloqa', dmca: 'DMCA' };
export const submitForm = asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  if (!FORMS[kind]) throw new ApiError(404, 'Noma’lum forma');
  const b = req.body || {};
  const cut = (v, n = 4000) => String(v ?? '').slice(0, n);
  const subject = kind === 'report' ? `Xatolik: ${cut(b.slug, 80)} — ${cut(b.reason, 80)}` : kind === 'dmca' ? `DMCA: ${cut(b.slug || b.url, 80)}` : cut(b.subject || 'Aloqa', 150);
  const message = kind === 'dmca' ? cut(b.details || b.message) : cut(b.message || b.reason);
  const t = await SupportTicket.create({
    kind, user: req.user?._id, name: cut(b.name || req.user?.name, 120), contact: cut(b.contact || b.email || req.user?.identifier, 200),
    subject: subject || FORMS[kind], message: message || '—', meta: { ...b, message: undefined, details: undefined },
  });
  res.status(201).json({ ok: true, id: t._id });
});

/* ---------- Foydalanuvchi holati (kirgandan so'ng bir marta yuklanadi) ---------- */
export const state = asyncHandler(async (req, res) => {
  const uid = req.user._id;
  const [hist, progs, ratings, reacts] = await Promise.all([
    WatchHistory.find({ user: uid }).sort('-at').limit(50).lean(),
    WatchProgress.find({ user: uid, episode: null }).lean(),
    Review.find({ user: uid }).select('kind target rating').lean(),
    Reaction.find({ user: uid }).select('kind target value').lean(),
  ]);
  const favs = req.user.favorites.map((f) => ({ kind: f.kind, id: f.item }));
  const map = await slugMap([...favs, ...hist.map((h) => ({ kind: h.kind, id: h.content })), ...progs.map((p) => ({ kind: p.kind, id: p.content })), ...ratings.map((r) => ({ kind: r.kind, id: r.target })), ...reacts.map((r) => ({ kind: r.kind, id: r.target }))]);
  const s = (kind, id) => map.get(`${kind}:${id}`);
  const progress = {};
  for (const p of progs) { const sl = s(p.kind, p.content); if (sl) progress[sl] = { time: p.position, duration: p.duration, ...(p.season ? { season: p.season, episode: p.episodeNo } : {}), at: new Date(p.updatedAt).getTime() }; }
  const ratingMap = {}; for (const r of ratings) { const sl = s(r.kind, r.target); if (sl) ratingMap[sl] = r.rating; }
  const reactMap = {}; for (const r of reacts) { const sl = s(r.kind, r.target); if (sl) reactMap[sl] = r.value; }
  res.json({
    favorites: favs.map((f) => s(f.kind, f.id)).filter(Boolean),
    history: hist.map((h) => ({ slug: s(h.kind, h.content), at: new Date(h.at).getTime() })).filter((h) => h.slug),
    progress, ratings: ratingMap, reactions: reactMap,
  });
});

export const toggleFavorite = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.body.slug, '_id');
  const u = await User.findById(req.user._id);
  const i = u.favorites.findIndex((f) => f.kind === kind && String(f.item) === String(doc._id));
  if (i >= 0) u.favorites.splice(i, 1); else u.favorites.push({ kind, item: doc._id });
  await u.save();
  res.json({ favorite: i < 0 });
});

export const historyAdd = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.body.slug, '_id');
  await WatchHistory.findOneAndUpdate({ user: req.user._id, kind, content: doc._id }, { at: new Date() }, { upsert: true, setDefaultsOnInsert: true });
  res.json({ ok: true });
});
export const historyRemove = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.params.slug, '_id');
  await WatchHistory.deleteOne({ user: req.user._id, kind, content: doc._id });
  res.json({ ok: true });
});
export const historyClear = asyncHandler(async (req, res) => { await WatchHistory.deleteMany({ user: req.user._id }); res.json({ ok: true }); });

export const progressSave = asyncHandler(async (req, res) => {
  const { slug, time = 0, duration = 0, season = 0, episode = 0, viewId, seconds } = req.body;
  const { kind, doc } = await bySlug(slug, '_id');
  await WatchProgress.findOneAndUpdate({ user: req.user._id, kind, content: doc._id, episode: null },
    { position: Math.max(0, +time || 0), duration: Math.max(0, +duration || 0), season: +season || 0, episodeNo: +episode || 0 }, { upsert: true, setDefaultsOnInsert: true });
  if (viewId && seconds >= 0) await View.updateOne({ _id: viewId, user: req.user._id }, { seconds: Math.min(+seconds, 86400) }).catch(() => {});
  res.json({ ok: true });
});
export const progressRemove = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.params.slug, '_id');
  await WatchProgress.deleteOne({ user: req.user._id, kind, content: doc._id, episode: null });
  res.json({ ok: true });
});

export const rate = asyncHandler(async (req, res) => {
  const n = Math.round(+req.body.rating);
  if (!(n >= 1 && n <= 10)) throw new ApiError(400, 'Baho 1 dan 10 gacha bo‘lishi kerak');
  const { kind, doc } = await bySlug(req.body.slug, '_id');
  await Review.findOneAndUpdate({ user: req.user._id, kind, target: doc._id }, { rating: n }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
  await recalcRating(kind, doc._id);
  const d = await M(kind).findById(doc._id).select('ratingAvg ratingCount imdbRating kinopoiskRating').lean();
  res.json({ rating: d.ratingCount ? d.ratingAvg : d.imdbRating || d.kinopoiskRating || 0, votes: d.ratingCount });
});

export const react = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.body.slug, '_id');
  const value = req.body.value;
  const key = { user: req.user._id, kind, target: doc._id };
  if (value === 'like' || value === 'dislike') await Reaction.findOneAndUpdate(key, { value }, { upsert: true, setDefaultsOnInsert: true });
  else await Reaction.deleteOne(key);
  const [likes, dislikes] = await Promise.all([Reaction.countDocuments({ kind, target: doc._id, value: 'like' }), Reaction.countDocuments({ kind, target: doc._id, value: 'dislike' })]);
  await M(kind).updateOne({ _id: doc._id }, { likes, dislikes });
  res.json({ likes, dislikes });
});

/* ---------- Izohlar ---------- */
export const commentCreate = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.body.slug, '_id');
  const c = await Comment.create({ user: req.user._id, kind, target: doc._id, text: req.body.text });
  res.status(201).json(commentJson({ ...c.toObject(), user: { _id: req.user._id, name: req.user.name, avatar: req.user.avatar } }));
});
const ownComment = async (req) => {
  const c = await Comment.findById(req.params.id);
  if (!c || String(c.user) !== String(req.user._id)) throw new ApiError(404, 'Izoh topilmadi');
  return c;
};
export const commentUpdate = asyncHandler(async (req, res) => { const c = await ownComment(req); c.text = req.body.text; c.edited = true; await c.save(); res.json({ ok: true }); });
export const commentDelete = asyncHandler(async (req, res) => { const c = await ownComment(req); await c.deleteOne(); res.json({ ok: true }); });
export const commentReport = asyncHandler(async (req, res) => { await Comment.updateOne({ _id: req.params.id }, { reported: true }); res.json({ ok: true }); });
export const myComments = asyncHandler(async (req, res) => {
  const list = await Comment.find({ user: req.user._id }).sort('-createdAt').limit(300).lean();
  const map = await slugMap(list.map((c) => ({ kind: c.kind, id: c.target })));
  res.json(list.map((c) => ({ id: String(c._id), slug: map.get(`${c.kind}:${c.target}`), text: c.text, at: new Date(c.createdAt).getTime(), edited: c.edited })).filter((c) => c.slug));
});

/* ---------- Video: imzolangan manbalar ---------- */
export const watch = asyncHandler(async (req, res) => {
  const { kind, doc } = await bySlug(req.params.slug, 'title quality isPremium videoUrl sources audios subtitles');
  if (doc.isPremium && !premiumNow(req.user)) throw new ApiError(402, 'Bu kino faqat Premium obunachilar uchun');
  let src = doc;
  if (kind === 'Series') {
    const season = await Season.findOne({ series: doc._id, number: +req.query.season || 1 });
    const ep = season && (await Episode.findOne({ season: season._id, number: +req.query.episode || 1 }));
    if (!ep) throw new ApiError(404, 'Bu qism topilmadi');
    src = ep;
  }
  const sources = [];
  for (const q of src.sources || []) if (q.url) sources.push({ label: q.quality || doc.quality || 'Asosiy', src: signMedia(q.url) });
  if (!sources.length && src.videoUrl) sources.push({ label: doc.quality || 'Asosiy', src: signMedia(src.videoUrl) });
  for (const a of src.audios?.length ? src.audios : doc.audios || []) if (a.url) sources.push({ label: a.label || a.lang || 'Audio', src: signMedia(a.url) });
  if (!sources.length) throw new ApiError(404, 'Video hali yuklanmagan');
  const subs = (src.subtitles?.length ? src.subtitles : doc.subtitles || []).filter((t) => t.url).map((t) => ({ label: t.label || t.lang, lang: t.lang || 'uz', src: t.url }));
  const view = await View.create({ user: req.user._id, kind, content: doc._id, genres: doc.genres });
  await M(kind).updateOne({ _id: doc._id }, { $inc: { views: 1 } });
  res.json({ sources, subtitles: subs, viewId: view._id });
});

/* ---------- Profil: rasm va hisobni o'chirish ---------- */
const dir = UPLOAD_DIR;
export const avatarUploader = multer({
  storage: multer.diskStorage({ destination: dir, filename: (_r, f, cb) => cb(null, `av_${crypto.randomBytes(10).toString('hex')}${path.extname(f.originalname).toLowerCase()}`) }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => (['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(f.originalname).toLowerCase()) ? cb(null, true) : cb(new ApiError(400, 'Faqat JPG, PNG yoki WEBP rasm'))),
}).single('file');
export const avatarSave = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Rasm tanlanmadi');
  const u = await User.findById(req.user._id);
  const old = u.avatar;
  u.avatar = `/uploads/${req.file.filename}`; await u.save();
  if (old?.startsWith('/uploads/av_')) fs.promises.unlink(path.join(dir, path.basename(old))).catch(() => {});
  res.json({ user: u });
});
export const deleteAccount = asyncHandler(async (req, res) => {
  if (req.user.role !== 'user') throw new ApiError(403, 'Xodim akkauntini faqat direktor o‘chira oladi');
  const id = req.user._id;
  await Promise.all([Review.deleteMany({ user: id }), Comment.deleteMany({ user: id }), Reaction.deleteMany({ user: id }), WatchHistory.deleteMany({ user: id }), WatchProgress.deleteMany({ user: id }), View.deleteMany({ user: id })]);
  await User.deleteOne({ _id: id });
  await logActivity(req, 'delete', 'Foydalanuvchi', id, `Hisob o‘chirildi: ${req.user.name}`, 'success', req.user);
  clearAuthCookies(res);
  res.json({ ok: true });
});
