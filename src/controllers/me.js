import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Episode from '../models/Episode.js';
import Review from '../models/Review.js';
import SupportTicket from '../models/SupportTicket.js';
import Subscription from '../models/Subscription.js';
import Payment from '../models/Payment.js';
import PlatformSettings from '../models/PlatformSettings.js';
import WatchProgress from '../models/WatchProgress.js';
import View from '../models/View.js';
import { ApiError, asyncHandler, modelName } from '../utils/helpers.js';
import { recalcRating } from './admin.js';
import { logActivity } from '../services/activity.js';

const M = (kind) => (kind === 'Series' ? Series : Movie);
const CARD = 'title poster banner year category isPremium ratingAvg status';
const isPremiumNow = (u) => ['director', 'admin'].includes(u.role) || (u.isPremium && (!u.premiumUntil || u.premiumUntil > new Date()));

export const watchSource = asyncHandler(async (req, res) => {
  const kind = modelName(req.params.kind);
  const c = await M(kind).findOne({ _id: req.params.id, status: 'published' }).populate('genres', 'name');
  if (!c) throw new ApiError(404, 'Kontent topilmadi yoki tomoshadan chiqarilgan');
  if (c.isPremium && !isPremiumNow(req.user)) throw new ApiError(402, 'Bu kontent faqat Premium obunachilar uchun');
  let src = c, episode = null;
  if (kind === 'Series') {
    episode = await Episode.findOne({ _id: req.query.episode, series: c._id });
    if (!episode) throw new ApiError(404, 'Qism topilmadi');
    src = episode;
  }
  const prog = await WatchProgress.findOne({ user: req.user._id, kind, content: c._id, episode: episode?._id || null });
  res.json({
    title: c.title, episodeTitle: episode ? `${episode.number}-qism ${episode.title || ''}` : null,
    videoUrl: src.videoUrl, sources: src.sources, audios: src.audios?.length ? src.audios : c.audios, subtitles: src.subtitles?.length ? src.subtitles : c.subtitles,
    position: prog?.position || 0,
  });
});

export const watchStart = asyncHandler(async (req, res) => {
  const kind = modelName(req.body.kind);
  const c = await M(kind).findOne({ _id: req.body.id, status: 'published' }).select('genres').lean();
  if (!c) throw new ApiError(404, 'Kontent topilmadi');
  await M(kind).updateOne({ _id: c._id }, { $inc: { views: 1 } });
  const v = await View.create({ user: req.user._id, kind, content: c._id, genres: c.genres });
  res.json({ viewId: v._id });
});
export const watchProgress = asyncHandler(async (req, res) => {
  const { id, episode = null, position = 0, duration = 0, viewId, seconds } = req.body;
  const kind = modelName(req.body.kind);
  await WatchProgress.findOneAndUpdate({ user: req.user._id, kind, content: id, episode }, { position, duration }, { upsert: true, setDefaultsOnInsert: true });
  if (viewId && seconds >= 0) await View.updateOne({ _id: viewId, user: req.user._id }, { seconds: Math.min(+seconds, 86400) });
  res.json({ ok: true });
});
export const history = asyncHandler(async (req, res) => {
  const rows = await WatchProgress.find({ user: req.user._id }).sort('-updatedAt').limit(60).populate('episode', 'number title');
  const items = [];
  for (const r of rows) {
    const c = await M(r.kind).findById(r.content).select(CARD);
    if (c) items.push({ ...c.toObject(), kind: r.kind, episode: r.episode, position: r.position, duration: r.duration, watchedAt: r.updatedAt });
  }
  res.json(items);
});

export const favorites = asyncHandler(async (req, res) => {
  const items = [];
  for (const f of req.user.favorites) {
    const c = await M(f.kind).findOne({ _id: f.item, status: 'published' }).select(CARD);
    if (c) items.push({ ...c.toObject(), kind: f.kind });
  }
  res.json(items);
});
export const toggleFavorite = asyncHandler(async (req, res) => {
  const kind = modelName(req.body.kind);
  const u = await User.findById(req.user._id);
  const i = u.favorites.findIndex((f) => f.kind === kind && String(f.item) === String(req.body.id));
  if (i >= 0) u.favorites.splice(i, 1); else u.favorites.push({ kind, item: req.body.id });
  await u.save();
  res.json({ favorite: i < 0, favorites: u.favorites });
});

export const postReview = asyncHandler(async (req, res) => {
  const kind = modelName(req.body.kind);
  const exists = await M(kind).exists({ _id: req.body.id, status: 'published' });
  if (!exists) throw new ApiError(404, 'Kontent topilmadi');
  const r = await Review.findOneAndUpdate(
    { user: req.user._id, kind, target: req.body.id },
    { rating: req.body.rating, comment: req.body.comment || '', hidden: false },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
  await recalcRating(kind, r.target);
  res.status(201).json(r);
});
export const reportReview = asyncHandler(async (req, res) => {
  await Review.updateOne({ _id: req.params.id }, { reported: true });
  res.json({ ok: true });
});

export const createTicket = asyncHandler(async (req, res) => {
  const t = await SupportTicket.create({ user: req.user._id, subject: req.body.subject, message: req.body.message });
  res.status(201).json(t);
});
export const myTickets = asyncHandler(async (req, res) => res.json(await SupportTicket.find({ user: req.user._id }).sort('-createdAt')));

export const mySubscription = asyncHandler(async (req, res) => {
  res.json({
    isPremium: isPremiumNow(req.user), premiumUntil: req.user.premiumUntil,
    payments: await Payment.find({ user: req.user._id }).sort('-createdAt').limit(20),
  });
});
export const subscribe = asyncHandler(async (req, res) => {
  const s = await PlatformSettings.get();
  const plan = s.plans.find((p) => p.key === req.body.plan);
  if (!plan) throw new ApiError(400, 'Tarif topilmadi');
  const pending = await Payment.exists({ user: req.user._id, status: 'pending' });
  if (pending) throw new ApiError(409, 'Sizda tasdiqlanmagan to‘lov mavjud');
  const sub = await Subscription.create({ user: req.user._id, plan: plan.key, planName: plan.name });
  const pay = await Payment.create({ user: req.user._id, subscription: sub._id, amount: plan.price, method: 'manual' });
  await logActivity(req, 'create', 'To‘lov', pay._id, `Obuna so‘rovi: ${plan.name}`);
  res.status(201).json(pay);
});

export const updateProfile = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id);
  const b = req.body || {};
  if (typeof b.name === 'string' && b.name.trim()) u.name = b.name.trim();
  if (typeof b.username === 'string') u.username = b.username.trim().replace(/^@/, '');
  if (typeof b.avatar === 'string') {
    if (b.avatar && !/^(\/uploads\/|https:\/\/)/.test(b.avatar)) throw new ApiError(400, 'Rasm manzili noto‘g‘ri');
    u.avatar = b.avatar;
  }
  if (Array.isArray(b.genres)) u.genres = b.genres.map(String).slice(0, 12);
  if (b.notify && typeof b.notify === 'object') u.notify = { telegram: !!b.notify.telegram, sms: !!b.notify.sms, episodes: !!b.notify.episodes };
  if (u.role === 'user') {
    if (typeof b.phone === 'string') {
      const ph = b.phone.replace(/[^\d+]/g, '').slice(0, 20);
      if (ph && ph !== u.phone && (await User.exists({ phone: ph, _id: { $ne: u._id } }))) throw new ApiError(409, 'Bu telefon raqam boshqa hisobga biriktirilgan');
      u.phone = ph;
    }
    if (typeof b.email === 'string' && b.email.trim() && /\.invalid$/i.test(u.email)) {
      // telefon/Telegram orqali ochilgan hisobga haqiqiy email biriktirish
      const em = b.email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(em)) throw new ApiError(400, 'Email noto‘g‘ri kiritilgan');
      if (await User.exists({ email: em, _id: { $ne: u._id } })) throw new ApiError(409, 'Bu email boshqa hisobga biriktirilgan');
      u.email = em;
    }
  }
  await u.save();
  res.json({ user: u });
});
export const changePassword = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id).select('+password');
  const { current, next } = req.body;
  if (!next || next.length < 8) throw new ApiError(400, 'Yangi parol kamida 8 ta belgi bo‘lishi kerak');
  if (u.password && !(await bcrypt.compare(String(current || ''), u.password))) throw new ApiError(400, 'Joriy parol noto‘g‘ri');
  u.password = await bcrypt.hash(next, 12);
  u.tokenVersion += 1;
  await u.save();
  res.json({ ok: true });
});
