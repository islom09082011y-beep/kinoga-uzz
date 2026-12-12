import jwt from 'jsonwebtoken';
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const base = () => ({
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: process.env.COOKIE_SAMESITE || 'lax',
  path: '/',
});
// Kirish tokeni muddati (standart 15 daqiqa; ACCESS_TTL=30s kabi sinov uchun o'zgartiriladi). Muddati tugasa, sessiya refresh token bilan o'zi yangilanadi.
const ttl = () => process.env.ACCESS_TTL || '15m';
const ttlMs = () => { const m = /^(\d+)\s*([sm])$/.exec(ttl()) || [0, 15, 'm']; return Number(m[1]) * (m[2] === 's' ? 1000 : 60000); };
export const signAccess = (u) => jwt.sign({ id: u._id, role: u.role }, process.env.JWT_ACCESS_SECRET, { expiresIn: ttl() });
export const signRefresh = (u) => jwt.sign({ id: u._id, v: u.tokenVersion }, process.env.JWT_REFRESH_SECRET, { expiresIn: '7d' });
export function setAuthCookies(res, u) {
  res.cookie('access_token', signAccess(u), { ...base(), maxAge: ttlMs() });
  res.cookie('refresh_token', signRefresh(u), { ...base(), maxAge: 7 * 24 * 3600 * 1000 });
}
export function clearAuthCookies(res) {
  res.clearCookie('access_token', base());
  res.clearCookie('refresh_token', base());
}
export const modelName = (kind) => (String(kind).toLowerCase() === 'series' ? 'Series' : 'Movie');
