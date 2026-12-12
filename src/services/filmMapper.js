import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Season from '../models/Season.js';
import Episode from '../models/Episode.js';
import View from '../models/View.js';

const TYPE = { Movie: { film: 'kino', anime: 'anime', multfilm: 'multfilm' }, Series: { serial: 'serial', anime: 'anime', multfilm: 'multfilm' } };
const dur = (m) => (m > 0 ? (m >= 60 ? `${Math.floor(m / 60)}s ${m % 60}m` : `${m}m`) : '');
const track = (t) => ({ label: t.label || t.lang || 'Subtitr', lang: t.lang || 'uz', src: t.url });

export function toFilm(d, kind, seasons = [], stats) {
  const votes = d.ratingCount || 0;
  const year = d.year || new Date(d.createdAt).getFullYear();
  const f = {
    id: String(d._id), kind, slug: d.slug, code: d.code, title: d.title,
    image: d.poster || '', banner: d.banner || '', year,
    rating: votes ? d.ratingAvg : d.imdbRating || d.kinopoiskRating || 0,
    genres: (d.genres || []).map((g) => g.name).filter(Boolean),
    type: TYPE[kind][d.category] || (kind === 'Series' ? 'serial' : 'kino'),
    quality: d.quality || 'HD', duration: kind === 'Movie' ? dur(d.duration) : seasons.length ? `${seasons.length} mavsum` : '',
    sound: d.audios?.[0]?.label || '', country: d.country || '',
    addedAt: Math.floor(new Date(d.createdAt).getTime() / 1000), views: d.views || 0,
    description: d.description || '', director: d.director || '', cast: d.cast || [], ageRating: d.ageRating || '',
    language: d.audios?.[0]?.label || '', votes, premium: !!d.isPremium, likes: d.likes || 0, dislikes: d.dislikes || 0,
    stats: stats || { day: 0, week: 0, month: 0 },
  };
  if (d.trailer) f.trailer = d.trailer;
  if (d.subtitles?.length) f.subtitles = d.subtitles.filter((t) => t.url).map(track);
  if (kind === 'Series') f.seasons = seasons;
  return f;
}

let cache = { at: 0, data: null };
export const clearFilmCache = () => { cache = { at: 0, data: null }; };

/** Barcha nashr qilingan (litsenziyali) film va seriallar: sayt kutgan shaklda. 30 soniya keshlanadi. */
export async function allFilms() {
  if (cache.data && Date.now() - cache.at < 30_000) return cache.data;
  const since = new Date(Date.now() - 30 * 864e5);
  const [movies, series, seasons, eps, views] = await Promise.all([
    Movie.find({ status: 'published' }).select('-videoUrl -sources').populate('genres', 'name').lean(),
    Series.find({ status: 'published' }).populate('genres', 'name').lean(),
    Season.find().sort('number').lean(),
    Episode.find().select('series season number title duration').sort('number').lean(),
    View.find({ createdAt: { $gte: since } }).select('content createdAt').limit(200000).lean(),
  ]);
  const stat = {}; const now = Date.now();
  for (const v of views) {
    const s = (stat[v.content] ||= { day: 0, week: 0, month: 0 }); const age = now - new Date(v.createdAt).getTime();
    s.month++; if (age < 7 * 864e5) s.week++; if (age < 864e5) s.day++;
  }
  const bySeries = {};
  for (const s of seasons) (bySeries[s.series] ||= []).push({ number: s.number, title: s.title || '', episodes: eps.filter((e) => String(e.season) === String(s._id)).map((e) => ({ number: e.number, title: e.title || '', duration: e.duration || 0 })) });
  const data = [
    ...movies.map((d) => toFilm(d, 'Movie', [], stat[d._id])),
    ...series.map((d) => toFilm(d, 'Series', bySeries[d._id] || [], stat[d._id])),
  ].filter((f) => f.slug);
  cache = { at: Date.now(), data };
  return data;
}
