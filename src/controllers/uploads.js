import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { TMP_DIR, TRAILER_DIR, VIDEO_DIR } from '../config/paths.js';
import { ApiError, asyncHandler } from '../utils/helpers.js';
import { logActivity } from '../services/activity.js';
import { importImage } from '../services/importImage.js';

/** Har qanday hajmdagi video: bo'laklab yuklash (uzilsa qolgan joyidan davom ettiriladi). */
export const CHUNK_SIZE = 16 * 1024 * 1024;
const EXT = ['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.avi', '.ts'];
const TRAILER_EXT = ['.mp4', '.webm', '.mov', '.m4v'];
const trailerMax = () => (+process.env.TRAILER_MAX_MB || 500) * 1024 * 1024;
const maxBytes = () => (+process.env.MAX_VIDEO_MB > 0 ? +process.env.MAX_VIDEO_MB * 1024 * 1024 : Infinity);
const idOk = (id) => /^[a-f0-9]{24}$/.test(id);
const metaPath = (id) => path.join(TMP_DIR, `${id}.json`);
const partPath = (id) => path.join(TMP_DIR, `${id}.part`);
const readMeta = async (id, user) => {
  if (!idOk(id)) throw new ApiError(400, 'Yuklash identifikatori noto‘g‘ri');
  let m;
  try { m = JSON.parse(await fs.promises.readFile(metaPath(id), 'utf8')); } catch { throw new ApiError(404, 'Yuklash topilmadi yoki muddati tugagan. Qaytadan boshlang.'); }
  if (user.role !== 'director' && String(m.owner) !== String(user._id)) throw new ApiError(403, 'Bu yuklash sizniki emas');
  return m;
};
const writeMeta = (id, m) => fs.promises.writeFile(metaPath(id), JSON.stringify(m));

export const videoInit = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || ''), size = Number(req.body?.size);
  const ext = path.extname(name).toLowerCase();
  const trailer = req.body?.purpose === 'trailer';
  if (!(trailer ? TRAILER_EXT : EXT).includes(ext)) throw new ApiError(400, trailer ? `Treyler uchun mp4 yoki webm (qisqa video) yuklang. Ruxsat: ${TRAILER_EXT.join(', ')}` : `Bu format qabul qilinmaydi. Ruxsat: ${EXT.join(', ')}`);
  if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, 'Fayl hajmi noto‘g‘ri');
  if (trailer && size > trailerMax()) throw new ApiError(400, `Treyler qisqa video bo‘lishi kerak: ${Math.round(trailerMax() / 1048576)} MB dan oshmasin (30–90 soniya)`);
  if (!trailer && size > maxBytes()) throw new ApiError(400, `Fayl juda katta (chegara ${process.env.MAX_VIDEO_MB} MB). backend/.env da MAX_VIDEO_MB=0 qilsangiz chegara olinadi.`);
  const id = crypto.randomBytes(12).toString('hex');
  await fs.promises.writeFile(partPath(id), '');
  await writeMeta(id, { name, ext, size, received: 0, owner: String(req.user._id), created: Date.now(), purpose: trailer ? 'trailer' : 'video' });
  res.json({ uploadId: id, chunkSize: CHUNK_SIZE });
});

export const videoStatus = asyncHandler(async (req, res) => {
  const m = await readMeta(req.params.id, req.user);
  res.json({ received: m.received, size: m.size });
});

export const videoChunk = asyncHandler(async (req, res) => {
  const m = await readMeta(req.params.id, req.user);
  const offset = Number(req.query.offset);
  if (!Number.isInteger(offset) || offset < 0) throw new ApiError(400, 'offset noto‘g‘ri');
  const len = Number(req.headers['content-length'] || 0);
  if (len > CHUNK_SIZE * 2) throw new ApiError(413, 'Bo‘lak juda katta');
  if (offset < m.received) { req.resume(); return res.json({ received: m.received }); } // qayta yuborilgan bo'lak: allaqachon bor
  if (offset > m.received) { req.resume(); return res.status(409).json({ message: 'Bo‘laklar tartibi buzildi', received: m.received }); }
  if (m.received + len > m.size) { req.resume(); throw new ApiError(400, 'Bo‘laklar fayl hajmidan oshib ketdi'); }
  const part = partPath(req.params.id);
  let bytes = 0;
  req.on('data', (c) => { bytes += c.length; });
  try {
    await pipeline(req, fs.createWriteStream(part, { flags: 'a' }));
  } catch (e) {
    await fs.promises.truncate(part, m.received).catch(() => {}); // yarim bo'lak tashlab yuboriladi
    throw new ApiError(400, 'Bo‘lak to‘liq kelmadi, qayta uriniladi');
  }
  if (m.received + bytes > m.size) { await fs.promises.truncate(part, m.received).catch(() => {}); throw new ApiError(400, 'Bo‘laklar fayl hajmidan oshib ketdi'); }
  m.received += bytes;
  await writeMeta(req.params.id, m);
  res.json({ received: m.received });
});

export const videoComplete = asyncHandler(async (req, res) => {
  const m = await readMeta(req.params.id, req.user);
  if (m.received !== m.size) return res.status(409).json({ message: `Fayl to‘liq yuklanmadi (${m.received}/${m.size})`, received: m.received });
  const filename = `${crypto.randomBytes(14).toString('hex')}${m.ext}`;
  const trailer = m.purpose === 'trailer';
  await fs.promises.rename(partPath(req.params.id), path.join(trailer ? TRAILER_DIR : VIDEO_DIR, filename));
  await fs.promises.unlink(metaPath(req.params.id)).catch(() => {});
  await logActivity(req, 'upload', trailer ? 'Treyler' : 'Video', filename, `${trailer ? 'Treyler' : 'Video'} yuklandi: ${m.name} (${(m.size / 1048576).toFixed(0)} MB)`);
  res.json({ url: `/uploads/${trailer ? 'trailers' : 'videos'}/${filename}`, size: m.size });
});

export const importImageRoute = asyncHandler(async (req, res) => res.json({ url: await importImage(req.body?.url) }));

/** Tugallanmagan (48 soatdan eski) vaqtinchalik yuklashlarni tozalaydi */
export async function cleanupTmp() {
  const now = Date.now();
  for (const f of await fs.promises.readdir(TMP_DIR).catch(() => [])) {
    const p = path.join(TMP_DIR, f);
    const st = await fs.promises.stat(p).catch(() => null);
    if (st && now - st.mtimeMs > 48 * 3600 * 1000) await fs.promises.unlink(p).catch(() => {});
  }
}
