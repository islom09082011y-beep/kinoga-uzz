import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { ApiError, asyncHandler } from '../utils/helpers.js';

async function resolve(req) {
  const t = req.cookies?.access_token;
  if (!t) return null;
  const p = jwt.verify(t, process.env.JWT_ACCESS_SECRET);
  const user = await User.findById(p.id);
  return user && user.status === 'active' ? user : null;
}
export const protect = asyncHandler(async (req, _res, next) => {
  let user;
  try { user = await resolve(req); } catch { throw new ApiError(401, 'Sessiya muddati tugagan'); }
  if (!user) throw new ApiError(401, 'Tizimga kiring');
  req.user = user;
  next();
});
export const optionalAuth = async (req, _res, next) => {
  try { req.user = await resolve(req); } catch { req.user = null; }
  next();
};
export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user.role) ? next() : next(new ApiError(403, 'Bu amal uchun ruxsat yo‘q'));
export const requirePerm = (perm) => (req, _res, next) =>
  req.user.role === 'director' || (req.user.role === 'admin' && req.user.permissions.includes(perm))
    ? next()
    : next(new ApiError(403, 'Sizda bu bo‘lim uchun vakolat yo‘q'));
export const isStaff = (u) => u && ['director', 'admin'].includes(u.role);
