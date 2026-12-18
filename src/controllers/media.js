import fs from 'fs';
import path from 'path';
import FileBlob from '../models/FileBlob.js';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Episode from '../models/Episode.js';
import License from '../models/License.js';
import { TRAILER_DIR, VIDEO_DIR } from '../config/paths.js';
import { ApiError, asyncHandler } from '../utils/helpers.js';
import { signMedia } from '../services/media.js';
import { logActivity } from '../services/activity.js';
import { clearFilmCache } from '../services/filmMapper.js';

const DIRS = { video: VIDEO_DIR, trailer: TRAILER_DIR };
const URLS = { video: (n) => `/uploads/videos/${n}`, trailer: (n) => `/uploads/trailers/${n}`, blob: (n) => `/uploads/${n}` };
const blobKind = (t) => (t.startsWith('image/') ? 'image' : t === 'application/pdf' ? 'document' : 'subtitle');

/** Qaysi fayl qayerda ishlatilayotganini topadi: manzil → ["Film: Nomi", ...] */
async function usageMap() {
  const map = new Map();
  const add = (url, label) => { if (url) map.set(url, [...(map.get(url) || []), label]); };
  const [movies, series, eps, lics] = await Promise.all([
    Movie.find().select('title poster banner trailer videoUrl sources subtitles').lean(),
    Series.find().select('title poster banner trailer subtitles').lean(),
    Episode.find().select('title number videoUrl sources subtitles').populate('series', 'title').lean(),
    License.find().select('owner documentUrl').lean(),
  ]);
  for (const m of movies) { const l = `Film: ${m.title}`; [m.poster, m.banner, m.trailer, m.videoUrl].forEach((u) => add(u, l)); (m.sources || []).forEach((x) => add(x.url, l)); (m.subtitles || []).forEach((x) => add(x.url, l)); }
  for (const s of series) { const l = `Serial: ${s.title}`; [s.poster, s.banner, s.trailer].forEach((u) => add(u, l)); (s.subtitles || []).forEach((x) => add(x.url, l)); }
  for (const e of eps) { const l = `Serial: ${e.series?.title || ''} — ${e.number}-qism`; add(e.videoUrl, l); (e.sources || []).forEach((x) => add(x.url, l)); (e.subtitles || []).forEach((x) => add(x.url, l)); }
  for (const l of lics) add(l.documentUrl, `Litsenziya: ${l.owner}`);
  return map;
}

export const list = asyncHandler(async (req, res) => {
  const want = req.query.kind || '';
  const items = [];
  const [blobs, used] = await Promise.all([FileBlob.find({ name: { $not: /^av_/ } }).select('-data').sort('-createdAt').limit(500).lean(), usageMap()]);
  for (const b of blobs) { const url = URLS.blob(b.name); items.push({ name: b.name, kind: blobKind(b.type), url, preview: url, size: b.size, createdAt: b.createdAt, usedBy: used.get(url) || [] }); }
  for (const [kind, dir] of Object.entries(DIRS)) {
    for (const name of await fs.promises.readdir(dir).catch(() => [])) {
      const st = await fs.promises.stat(path.join(dir, name)).catch(() => null);
      if (!st?.isFile()) continue;
      const url = URLS[kind](name);
      items.push({ name, kind, url, preview: kind === 'video' ? signMedia(url, 3600) : url, size: st.size, createdAt: st.mtime, usedBy: used.get(url) || [] });
    }
  }
  const out = items.filter((i) => !want || i.kind === want).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 300);
  const count = (k) => items.filter((i) => i.kind === k).length;
  res.json({ items: out, counts: { all: items.length, image: count('image'), video: count('video'), trailer: count('trailer'), document: count('document') + count('subtitle') } });
});

export const remove = asyncHandler(async (req, res) => {
  const { name, kind } = req.query;
  if (!/^[\w.-]+$/.test(name || '') || !['image', 'document', 'subtitle', 'video', 'trailer'].includes(kind)) throw new ApiError(400, 'Fayl ko‘rsatilmagan');
  const url = DIRS[kind] ? URLS[kind](name) : URLS.blob(name);
  const used = (await usageMap()).get(url) || [];
  if (used.length && req.query.force !== 'true') return res.status(409).json({ message: `Bu fayl ishlatilmoqda: ${used.slice(0, 3).join(', ')}${used.length > 3 ? '…' : ''}. O‘chirsangiz, u joylarda rasm/video yo‘qoladi.`, usedBy: used });
  if (DIRS[kind]) await fs.promises.unlink(path.join(DIRS[kind], name)).catch(() => { throw new ApiError(404, 'Fayl topilmadi'); });
  else if (!(await FileBlob.deleteOne({ name })).deletedCount) throw new ApiError(404, 'Fayl topilmadi');
  clearFilmCache();
  await logActivity(req, 'delete', 'Media', name, `Fayl o‘chirildi: ${name}${used.length ? ' (ishlatilayotgan edi)' : ''}`);
  res.json({ ok: true });
});
