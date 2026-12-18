import crypto from 'crypto';
// Yuklangan videolarga qisqa muddatli imzolangan havola: havola oshkor bo'lsa ham vaqti o'tgach ishlamaydi
const secret = () => process.env.MEDIA_SECRET || process.env.JWT_REFRESH_SECRET;
const mac = (name, exp) => crypto.createHmac('sha256', secret()).update(`${name}.${exp}`).digest('hex');
export function signMedia(url, ttlSec = +process.env.MEDIA_TTL_SEC || 24 * 3600) {
  if (!url?.startsWith('/uploads/videos/')) return url; // tashqi havolalar o'zgarmaydi
  const name = url.split('/').pop().split('?')[0];
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `/uploads/videos/${name}?exp=${exp}&sig=${mac(name, exp)}`;
}
export function verifyMedia(name, exp, sig) {
  if (!name || !exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const a = Buffer.from(mac(name, exp)), b = Buffer.from(String(sig));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
