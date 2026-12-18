import bcrypt from 'bcryptjs';
import User, { PERMISSIONS } from '../models/User.js';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import License from '../models/License.js';
import Payment from '../models/Payment.js';
import Subscription from '../models/Subscription.js';
import SupportTicket from '../models/SupportTicket.js';
import ActivityLog from '../models/ActivityLog.js';
import PlatformSettings from '../models/PlatformSettings.js';
import View from '../models/View.js';
import Genre from '../models/Genre.js';
import { ApiError, asyncHandler, escapeRegex } from '../utils/helpers.js';
import { logActivity } from '../services/activity.js';
import { daily, monthly, growth, sumLast } from '../services/stats.js';

const page = (req) => ({ page: Math.max(1, +req.query.page || 1), limit: Math.min(100, +req.query.limit || 20) });

export const dashboard = asyncHandler(async (req, res) => {
  const range = [7, 30, 90].includes(+req.query.range) ? +req.query.range : 30;
  const period = req.query.period || 'oylik';
  const paid = { status: 'paid' };
  const [uDaily, mDaily, sDaily, premDaily, revDaily, viewsDaily] = await Promise.all([
    daily(User, { match: { role: 'user' }, days: 90 }), daily(Movie, { days: 90 }), daily(Series, { days: 90 }),
    daily(Subscription, { match: { status: 'active' }, days: 90 }), daily(Payment, { match: paid, field: 'paidAt', sum: 'amount', days: 90 }),
    daily(View, { days: 90 }),
  ]);
  const cDaily = mDaily.map((d, i) => ({ date: d.date, value: d.value + sDaily[i].value }));
  const card = async (total, series) => ({ total, growth: growth(sumLast(series, 30), sumLast(series, 30, 30)), spark: series.slice(-14).map((d) => d.value) });
  const [users, movies, seriesN, premium, revenueTotal] = await Promise.all([
    User.countDocuments({ role: 'user' }), Movie.countDocuments(), Series.countDocuments(),
    User.countDocuments({ isPremium: true, premiumUntil: { $gt: new Date() } }),
    Payment.aggregate([{ $match: { ...paid, paidAt: { $gte: new Date(Date.now() - 30 * 864e5) } } }, { $group: { _id: null, v: { $sum: '$amount' } } }]),
  ]);

  let revenueChart;
  if (period === 'yillik') revenueChart = (await monthly(Payment, { match: paid, field: 'paidAt', sum: 'amount', months: 12 })).slice(-6);
  else if (period === 'haftalik') revenueChart = revDaily.slice(-7);
  else revenueChart = Array.from({ length: 5 }, (_, i) => { const chunk = revDaily.slice(60 + i * 6, 66 + i * 6); return { date: chunk[0].date, value: chunk.reduce((a, b) => a + b.value, 0) }; });

  const topRaw = [...(await Movie.find({ status: 'published' }).sort('-views').limit(10).populate('genres', 'name').select('title poster year genres views')).map((d) => ({ ...d.toObject(), kind: 'Movie' })),
    ...(await Series.find({ status: 'published' }).sort('-views').limit(10).populate('genres', 'name').select('title poster year genres views')).map((d) => ({ ...d.toObject(), kind: 'Series' }))]
    .sort((a, b) => b.views - a.views).slice(0, 10);

  const soon = new Date(Date.now() + 7 * 864e5);
  const [expiring, newTickets, published] = await Promise.all([
    License.find({ status: 'active', endDate: { $lte: soon, $gte: new Date() } }).populate('content', 'title').sort('endDate').limit(3),
    SupportTicket.find({ status: 'new' }).sort('-createdAt').limit(3),
    Promise.all([Movie.find({ status: 'published', updatedAt: { $gte: new Date(Date.now() - 7 * 864e5) } }).sort('-updatedAt').limit(2).select('title updatedAt'), Series.find({ status: 'published', updatedAt: { $gte: new Date(Date.now() - 7 * 864e5) } }).sort('-updatedAt').limit(1).select('title updatedAt')]),
  ]);
  const notifications = [
    ...expiring.map((l) => ({ type: 'warning', title: `Litsenziya muddati ${Math.max(0, Math.ceil((l.endDate - Date.now()) / 864e5))} kun ichida tugaydi`, sub: l.content?.title || '—', at: l.endDate })),
    ...newTickets.map((t) => ({ type: 'info', title: 'Yangi murojaat', sub: t.subject, at: t.createdAt })),
    ...published.flat().map((c) => ({ type: 'success', title: 'Kontent muvaffaqiyatli nashr qilindi', sub: c.title, at: c.updatedAt })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 5);

  res.json({
    cards: {
      users: await card(users, uDaily), content: await card(movies + seriesN, cDaily),
      premium: await card(premium, premDaily), revenue: { ...(await card(revenueTotal[0]?.v || 0, revDaily)) },
    },
    chart: uDaily.slice(-range).map((d, i) => ({ date: d.date, users: d.value, views: viewsDaily.slice(-range)[i].value })),
    top: topRaw,
    activities: await ActivityLog.find().sort('-createdAt').limit(6),
    revenueChart, revenueTotal: revenueChart.reduce((a, b) => a + b.value, 0),
    revenueGrowth: growth(sumLast(revDaily, 30), sumLast(revDaily, 30, 30)),
    notifications,
  });
});

/* ---------- Adminlar ---------- */
const cleanPerms = (p) => (Array.isArray(p) ? p.filter((x) => PERMISSIONS.includes(x)) : []);
export const adminsList = asyncHandler(async (req, res) => {
  const f = { role: 'admin' };
  if (req.query.q) f.$or = [{ name: { $regex: escapeRegex(req.query.q), $options: 'i' } }, { email: { $regex: escapeRegex(req.query.q), $options: 'i' } }];
  if (req.query.status) f.status = req.query.status;
  const { page: p, limit } = page(req);
  const [items, total] = await Promise.all([User.find(f).sort('-createdAt').skip((p - 1) * limit).limit(limit), User.countDocuments(f)]);
  res.json({ items, total, page: p, pages: Math.ceil(total / limit) || 1 });
});
export const adminCreate = asyncHandler(async (req, res) => {
  const { name, email, password, permissions } = req.body;
  if (!password || password.length < 8) throw new ApiError(400, 'Parol kamida 8 ta belgi bo‘lishi kerak');
  const u = await User.create({ name, email, password: await bcrypt.hash(password, 12), role: 'admin', permissions: cleanPerms(permissions) });
  await logActivity(req, 'create', 'Admin', u._id, `Admin yaratildi: ${u.email}`);
  res.status(201).json(u);
});
const findAdmin = async (id) => {
  const u = await User.findById(id);
  if (!u || u.role !== 'admin') throw new ApiError(404, 'Admin topilmadi');
  return u;
};
export const adminUpdate = asyncHandler(async (req, res) => {
  const u = await findAdmin(req.params.id);
  const { name, email, password, permissions, status } = req.body;
  if (name) u.name = name;
  if (email) u.email = email;
  if (permissions) u.permissions = cleanPerms(permissions);
  if (status && ['active', 'blocked'].includes(status)) u.status = status;
  if (password) { if (password.length < 8) throw new ApiError(400, 'Parol kamida 8 ta belgi'); u.password = await bcrypt.hash(password, 12); u.tokenVersion += 1; }
  await u.save();
  await logActivity(req, 'update', 'Admin', u._id, `Admin tahrirlandi: ${u.email}${status ? ` (holat: ${status})` : ''}`);
  res.json(u);
});
export const adminDelete = asyncHandler(async (req, res) => {
  const u = await findAdmin(req.params.id);
  await u.deleteOne();
  await logActivity(req, 'delete', 'Admin', u._id, `Admin o‘chirildi: ${u.email}`);
  res.json({ ok: true });
});

/* ---------- Foydalanuvchilar ---------- */
export const usersList = asyncHandler(async (req, res) => {
  const f = { role: 'user' };
  if (req.query.q) f.$or = [{ name: { $regex: escapeRegex(req.query.q), $options: 'i' } }, { email: { $regex: escapeRegex(req.query.q), $options: 'i' } }];
  if (['active', 'blocked'].includes(req.query.status)) f.status = req.query.status;
  if (req.query.premium === 'true') { f.isPremium = true; f.premiumUntil = { $gt: new Date() }; }
  if (req.query.premium === 'false') f.$and = [{ $or: [{ isPremium: false }, { premiumUntil: { $lte: new Date() } }] }];
  const { page: p, limit } = page(req);
  const [items, total] = await Promise.all([User.find(f).sort('-createdAt').skip((p - 1) * limit).limit(limit), User.countDocuments(f)]);
  res.json({ items, total, page: p, pages: Math.ceil(total / limit) || 1 });
});
export const userDetail = asyncHandler(async (req, res) => {
  const u = await User.findOne({ _id: req.params.id, role: 'user' });
  if (!u) throw new ApiError(404, 'Foydalanuvchi topilmadi');
  const [payments, views] = await Promise.all([Payment.find({ user: u._id }).sort('-createdAt').limit(10), View.countDocuments({ user: u._id })]);
  res.json({ user: u, payments, views });
});
export const userStatus = asyncHandler(async (req, res) => {
  const u = await User.findOne({ _id: req.params.id, role: 'user' });
  if (!u) throw new ApiError(404, 'Foydalanuvchi topilmadi');
  u.status = u.status === 'blocked' ? 'active' : 'blocked';
  if (u.status === 'blocked') u.tokenVersion += 1;
  await u.save();
  await logActivity(req, 'update', 'Foydalanuvchi', u._id, `${u.email} ${u.status === 'blocked' ? 'bloklandi' : 'blokdan chiqarildi'}`);
  res.json(u);
});

/* ---------- Moliya ---------- */
export const paymentsList = asyncHandler(async (req, res) => {
  const f = {}; if (req.query.status) f.status = req.query.status;
  const { page: p, limit } = page(req);
  const [items, total, sums] = await Promise.all([
    Payment.find(f).populate('user', 'name email').populate('subscription', 'planName').sort('-createdAt').skip((p - 1) * limit).limit(limit),
    Payment.countDocuments(f),
    Payment.aggregate([{ $group: { _id: '$status', v: { $sum: '$amount' }, n: { $sum: 1 } } }]),
  ]);
  res.json({ items, total, page: p, pages: Math.ceil(total / limit) || 1, sums });
});
export const paymentDecide = (approve) => asyncHandler(async (req, res) => {
  const pay = await Payment.findById(req.params.id);
  if (!pay || pay.status !== 'pending') throw new ApiError(400, 'To‘lov topilmadi yoki allaqachon ko‘rib chiqilgan');
  const sub = await Subscription.findById(pay.subscription);
  if (approve) {
    const s = await PlatformSettings.get();
    const plan = s.plans.find((x) => x.key === sub?.plan);
    const days = plan?.days || 30;
    const user = await User.findById(pay.user);
    const from = user.premiumUntil && user.premiumUntil > new Date() ? user.premiumUntil : new Date();
    const until = new Date(from.getTime() + days * 864e5);
    user.isPremium = true; user.premiumUntil = until; await user.save();
    pay.status = 'paid'; pay.paidAt = new Date();
    if (sub) { sub.status = 'active'; sub.startDate = from; sub.endDate = until; await sub.save(); }
  } else { pay.status = 'rejected'; if (sub) { sub.status = 'cancelled'; await sub.save(); } }
  await pay.save();
  await logActivity(req, approve ? 'approve' : 'reject', 'To‘lov', pay._id, `To‘lov ${approve ? 'tasdiqlandi' : 'rad etildi'}: ${pay.amount} ${pay.currency}`);
  res.json(await pay.populate('user', 'name email'));
});
export const subscriptionsList = asyncHandler(async (req, res) => {
  const f = {}; if (req.query.status) f.status = req.query.status;
  const { page: p, limit } = page(req);
  const [items, total] = await Promise.all([Subscription.find(f).populate('user', 'name email').sort('-createdAt').skip((p - 1) * limit).limit(limit), Subscription.countDocuments(f)]);
  res.json({ items, total, page: p, pages: Math.ceil(total / limit) || 1 });
});

/* ---------- Analitika ---------- */
async function recentViews() {
  return View.find({ createdAt: { $gte: new Date(Date.now() - 30 * 864e5) } }).select('user genres createdAt').limit(200000).lean();
}
export const analytics = asyncHandler(async (_req, res) => {
  const [usersMonthly, watchDaily, topMovies, topSeries, views] = await Promise.all([
    monthly(User, { match: { role: 'user' }, months: 12 }),
    daily(View, { sum: 'seconds', days: 30 }),
    Movie.find({ status: 'published' }).sort('-views').limit(10).select('title views').lean(),
    Series.find({ status: 'published' }).sort('-views').limit(10).select('title views').lean(),
    recentViews(),
  ]);
  // Kunlik noyob tashrifchilar va janrlar bo'yicha tomosha (JS orqali: har qanday MongoDB bilan ishlaydi)
  const perDay = {}, genreCount = {};
  for (const v of views) {
    const d = new Date(v.createdAt).toISOString().slice(0, 10);
    (perDay[d] ||= new Set()).add(String(v.user));
    for (const g of v.genres || []) genreCount[g] = (genreCount[g] || 0) + 1;
  }
  const visitorsDaily = watchDaily.map((d) => ({ date: d.date, value: perDay[d.date]?.size || 0 }));
  const top = Object.entries(genreCount).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const names = Object.fromEntries((await Genre.find({ _id: { $in: top.map(([id]) => id) } }).lean()).map((g) => [String(g._id), g.name]));
  res.json({
    visitorsDaily, usersMonthly,
    watchTime: watchDaily.map((d) => ({ date: d.date, value: Math.round(d.value / 60) })),
    topViewed: [...topMovies, ...topSeries].sort((a, b) => b.views - a.views).slice(0, 10),
    topGenres: top.map(([id, value]) => ({ name: names[id] || '—', value })),
  });
});

/* ---------- Faoliyat tarixi ---------- */
export const activityList = asyncHandler(async (req, res) => {
  const f = {};
  for (const k of ['actor', 'actorRole', 'result', 'action']) if (req.query[k]) f[k] = req.query[k];
  if (req.query.q) f.details = { $regex: escapeRegex(req.query.q), $options: 'i' };
  const { page: p, limit } = page(req);
  const [items, total] = await Promise.all([ActivityLog.find(f).sort('-createdAt').skip((p - 1) * limit).limit(limit), ActivityLog.countDocuments(f)]);
  res.json({ items, total, page: p, pages: Math.ceil(total / limit) || 1 });
});

/* ---------- Sozlamalar ---------- */
export const getSettings = asyncHandler(async (_req, res) => res.json(await PlatformSettings.get()));
export const putSettings = asyncHandler(async (req, res) => {
  const s = await PlatformSettings.get();
  for (const k of ['siteName', 'logo', 'language', 'maintenanceMode', 'allowRegistration']) if (k in req.body) s[k] = req.body[k];
  if (Array.isArray(req.body.plans)) {
    s.plans = req.body.plans.map((p) => ({ key: String(p.key || '').trim(), name: p.name, price: Math.max(0, +p.price || 0), days: Math.max(1, +p.days || 30), features: (p.features || []).filter(Boolean) })).filter((p) => p.key && p.name);
  }
  await s.save();
  await logActivity(req, 'update', 'Sozlamalar', s._id, 'Platforma sozlamalari yangilandi');
  res.json(s);
});
