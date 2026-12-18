import rateLimit from 'express-rate-limit';
import PlatformSettings from '../models/PlatformSettings.js';
import { isStaff } from './auth.js';
const msg = { message: 'Juda ko‘p so‘rov yuborildi. Birozdan so‘ng urinib ko‘ring.' };
export const apiLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false, message: msg });
export const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: msg });
export async function maintenanceGuard(req, res, next) {
  try {
    const s = await PlatformSettings.get();
    if (s.maintenanceMode && !isStaff(req.user)) return res.status(503).json({ message: 'Saytda texnik xizmat ishlari olib borilmoqda', maintenance: true });
    next();
  } catch (e) { next(e); }
}
