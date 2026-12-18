import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Season from '../models/Season.js';
import Episode from '../models/Episode.js';
import Genre from '../models/Genre.js';
import Review from '../models/Review.js';
import PlatformSettings from '../models/PlatformSettings.js';
import { ApiError, asyncHandler, escapeRegex, modelName } from '../utils/helpers.js';
import { deepLink } from '../services/telegram.js';

const LIST_FIELDS = 'title description year country genres poster banner category isPremium views ratingAvg ratingCount status duration';
const withKind = (docs, kind) => docs.map((d) => ({ ...d.toObject(), kind }));
const SECTIONS = {
  films: { Movie: { category: 'film' } },
  series: { Series: { category: 'serial' } },
  anime: { Movie: { category: 'anime' }, Series: { category: 'anime' } },
  cartoons: { Movie: { category: 'multfilm' }, Series: { category: 'multfilm' } },
  all: { Movie: {}, Series: {} },
};
async function fetchSection(section, { q, genre, sort = '-createdAt', limit = 24, page = 1 } = {}) {
  const cfg = SECTIONS[section] || SECTIONS.all;
  const base = { status: 'published' };
  if (genre) base.genres = genre;
  if (q) base.title = { $regex: escapeRegex(q), $options: 'i' };
  const out = [];
  for (const [kind, extra] of Object.entries(cfg)) {
    const M = kind === 'Series' ? Series : Movie;
    out.push(...withKind(await M.find({ ...base, ...extra }).select(LIST_FIELDS).populate('genres', 'name slug').sort(sort).limit(limit * page), kind));
  }
  const key = sort.replace('-', '');
  out.sort((a, b) => (sort.startsWith('-') ? (b[key] > a[key] ? 1 : -1) : (a[key] > b[key] ? 1 : -1)));
  return out.slice((page - 1) * limit, page * limit);
}

export const settings = asyncHandler(async (_req, res) => {
  const s = await PlatformSettings.get();
  res.json({ siteName: s.siteName, logo: s.logo, language: s.language, maintenanceMode: s.maintenanceMode, allowRegistration: s.allowRegistration, plans: s.plans, paymentInfo: s.paymentInfo });
});
export const genres = asyncHandler(async (_req, res) => res.json(await Genre.find().sort('name')));
export const home = asyncHandler(async (_req, res) => {
  const [latest, top, films, series, anime, cartoons] = await Promise.all([
    fetchSection('all', { limit: 12 }), fetchSection('all', { sort: '-views', limit: 12 }),
    fetchSection('films', { limit: 12 }), fetchSection('series', { limit: 12 }),
    fetchSection('anime', { limit: 12 }), fetchSection('cartoons', { limit: 12 }),
  ]);
  const hero = [...top, ...latest].filter((c) => c.banner || c.poster).slice(0, 5);
  res.json({ hero, rows: [
    { key: 'latest', title: 'Yangi qo‘shilganlar', items: latest },
    { key: 'top', title: 'Eng ko‘p ko‘rilganlar', items: top },
    { key: 'films', title: 'Filmlar', items: films },
    { key: 'series', title: 'Seriallar', items: series },
    { key: 'anime', title: 'Anime', items: anime },
    { key: 'cartoons', title: 'Multfilmlar', items: cartoons },
  ].filter((r) => r.items.length) });
});
export const browse = asyncHandler(async (req, res) => {
  const { section = 'all', q, genre, sort, page } = req.query;
  const allowed = ['-createdAt', '-views', '-ratingAvg', 'title', '-year'];
  res.json(await fetchSection(section, { q, genre, sort: allowed.includes(sort) ? sort : '-createdAt', page: +page || 1, limit: 30 }));
});
export const details = asyncHandler(async (req, res) => {
  const kind = modelName(req.params.kind);
  const M = kind === 'Series' ? Series : Movie;
  const d = await M.findOne({ _id: req.params.id, status: 'published' }).select('-sources -videoUrl').populate('genres', 'name slug');
  if (!d) throw new ApiError(404, 'Kontent topilmadi yoki tomoshadan chiqarilgan');
  const out = { ...d.toObject(), kind, telegramUrl: kind === 'Series' || d.telegramReady ? deepLink(kind, d._id) : '' };
  if (kind === 'Series') {
    const seasons = await Season.find({ series: d._id }).sort('number');
    const eps = await Episode.find({ series: d._id }).select('season number title description duration').sort('number');
    out.seasons = seasons.map((s) => ({ ...s.toObject(), episodes: eps.filter((e) => String(e.season) === String(s._id)) }));
  }
  const similar = await M.find({ status: 'published', _id: { $ne: d._id }, genres: { $in: d.genres.map((g) => g._id) } }).select(LIST_FIELDS).limit(8);
  out.similar = withKind(similar, kind);
  res.json(out);
});
export const reviews = asyncHandler(async (req, res) => {
  const items = await Review.find({ kind: modelName(req.query.kind), target: req.query.id, hidden: false }).populate('user', 'name avatar').sort('-createdAt').limit(100);
  res.json(items);
});
