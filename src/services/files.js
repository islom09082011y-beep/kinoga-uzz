import crypto from 'crypto';
import path from 'path';
import FileBlob from '../models/FileBlob.js';

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf', '.vtt': 'text/vtt', '.svg': 'image/svg+xml' };
export const mimeOf = (ext) => MIME[ext.toLowerCase()];

/** Faylni bazaga saqlaydi va ochiq manzilini (/uploads/...) qaytaradi. */
export async function saveBlob(buffer, ext, prefix = '') {
  const e = ext.toLowerCase();
  if (!MIME[e]) throw new Error('Fayl turi qo‘llab-quvvatlanmaydi');
  const name = `${prefix}${crypto.randomBytes(12).toString('hex')}${e}`;
  await FileBlob.create({ name, type: MIME[e], size: buffer.length, data: buffer });
  return `/uploads/${name}`;
}
export const deleteBlob = (url) => (url?.startsWith('/uploads/') ? FileBlob.deleteOne({ name: path.basename(url) }).catch(() => {}) : undefined);

/** /uploads/:name — diskda topilmasa bazadan beriladi (kesh bilan). */
export async function serveBlob(req, res, next) {
  try {
    const f = await FileBlob.findOne({ name: req.params.name });
    if (!f) return next();
    res.set({ 'Content-Type': f.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    if (f.type === 'image/svg+xml') res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.send(f.data);
  } catch (e) { next(e); }
}
