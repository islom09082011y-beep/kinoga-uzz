import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import User from '../models/User.js';
import PlatformSettings from '../models/PlatformSettings.js';
import { ApiError, asyncHandler, setAuthCookies, clearAuthCookies } from '../utils/helpers.js';
import { logActivity } from '../services/activity.js';

const MAX_ATTEMPTS = 5, LOCK_MIN = 15;
const isStaff = (u) => ['director', 'admin'].includes(u.role);
const gClient = () => new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

async function finishLogin(req, res, user, method) {
  user.loginAttempts = 0; user.lockUntil = undefined; user.lastLogin = new Date();
  await user.save();
  setAuthCookies(res, user);
  await logActivity(req, 'login', 'User', user._id, `Tizimga kirdi (${method})`, 'success', user);
  res.json({ user });
}
async function check2FA(user, otp) {
  if (!isStaff(user) || !user.twoFactorEnabled) return true;
  const u = await User.findById(user._id).select('+twoFactorSecret');
  return !!otp && authenticator.check(String(otp), u.twoFactorSecret);
}

// "email" yoki telefon (90 123 45 67 / +998901234567) ni bitta ko'rinishga keltiradi
function parseIdentifier(raw = '') {
  const v = String(raw).trim();
  if (v.includes('@')) {
    if (!/^\S+@\S+\.\S+$/.test(v)) throw new ApiError(400, 'Email noto‘g‘ri kiritilgan');
    return { email: v.toLowerCase() };
  }
  let d = v.replace(/\D/g, '');
  if (d.length === 9) d = `998${d}`;
  if (d.length < 11 || d.length > 15) throw new ApiError(400, 'To‘g‘ri telefon raqam yoki email kiriting');
  return { phone: `+${d}`, email: `p${d}@phone.invalid` };
}

export const register = asyncHandler(async (req, res) => {
  const s = await PlatformSettings.get();
  if (!s.allowRegistration) throw new ApiError(403, 'Hozircha ro‘yxatdan o‘tish yopilgan');
  const { name, identifier, email, password } = req.body;
  if (!password || password.length < 8) throw new ApiError(400, 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak');
  const id = parseIdentifier(identifier || email);
  if (await User.exists({ $or: [{ email: id.email }, ...(id.phone ? [{ phone: id.phone }] : [])] })) throw new ApiError(409, 'Bu raqam yoki email allaqachon ro‘yxatdan o‘tgan. Tizimga kiring.');
  // Rol hech qachon so'rovdan olinmaydi — faqat oddiy foydalanuvchi yaratiladi
  const user = await User.create({ name, ...id, password: await bcrypt.hash(password, 12), role: 'user' });
  setAuthCookies(res, user);
  await logActivity(req, 'register', 'User', user._id, 'Ro‘yxatdan o‘tdi', 'success', user);
  res.status(201).json({ user });
});

export const login = asyncHandler(async (req, res) => {
  const { identifier, email, password, otp } = req.body;
  let id; try { id = parseIdentifier(identifier || email); } catch { id = { email: '' }; }
  const user = id.email ? await User.findOne({ $or: [{ email: id.email }, ...(id.phone ? [{ phone: id.phone }] : [])] }).select('+password') : null;
  const fail = async (m) => { await logActivity(req, 'login', 'User', user?._id, `Muvaffaqiyatsiz kirish: ${identifier || email}`, 'failed', user || { name: String(identifier || email), role: 'user' }); throw new ApiError(401, m); };
  if (!user || !user.password) return fail('Login yoki parol noto‘g‘ri');
  if (user.lockUntil && user.lockUntil > new Date()) throw new ApiError(423, `Juda ko‘p urinish. ${LOCK_MIN} daqiqadan so‘ng urinib ko‘ring`);
  if (!(await bcrypt.compare(String(password), user.password))) {
    user.loginAttempts += 1;
    if (user.loginAttempts >= MAX_ATTEMPTS) { user.lockUntil = new Date(Date.now() + LOCK_MIN * 60000); user.loginAttempts = 0; }
    await user.save();
    return fail('Login yoki parol noto‘g‘ri');
  }
  if (user.status === 'blocked') throw new ApiError(403, 'Akkauntingiz bloklangan');
  if (isStaff(user) && user.twoFactorEnabled && !otp) return res.json({ need2fa: true });
  if (!(await check2FA(user, otp))) throw new ApiError(401, '2FA kodi noto‘g‘ri');
  await finishLogin(req, res, user, 'parol');
});

async function googleProfile({ credential, accessToken }) {
  if (credential) {
    try { return (await gClient().verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID })).getPayload(); }
    catch { throw new ApiError(401, 'Google token yaroqsiz'); }
  }
  if (accessToken) {
    // Access token bizning ilova uchun berilganini Google'dan tekshiramiz (aud)
    const ti = await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`)).json().catch(() => ({}));
    if (ti.aud !== process.env.GOOGLE_CLIENT_ID && ti.azp !== process.env.GOOGLE_CLIENT_ID) throw new ApiError(401, 'Google token bu ilova uchun emas');
    const ui = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } })).json().catch(() => ({}));
    if (!ui.sub) throw new ApiError(401, 'Google ma‘lumotlarini olib bo‘lmadi');
    return { sub: ui.sub, email: ui.email, email_verified: ui.email_verified, name: ui.name, picture: ui.picture };
  }
  throw new ApiError(400, 'Google token yuborilmadi');
}
export const googleLogin = asyncHandler(async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) throw new ApiError(500, 'Google orqali kirish sozlanmagan (backend/.env: GOOGLE_CLIENT_ID)');
  const payload = await googleProfile(req.body);
  if (!payload.email || !payload.email_verified) throw new ApiError(401, 'Google email tasdiqlanmagan');
  let user = await User.findOne({ $or: [{ googleId: payload.sub }, { email: payload.email.toLowerCase() }] });
  if (!user) {
    const s = await PlatformSettings.get();
    if (!s.allowRegistration) throw new ApiError(403, 'Hozircha ro‘yxatdan o‘tish yopilgan');
    user = await User.create({ name: payload.name || payload.email, email: payload.email, googleId: payload.sub, avatar: payload.picture || '', role: 'user' });
  } else if (!user.googleId) { user.googleId = payload.sub; if (!user.avatar) user.avatar = payload.picture || ''; }
  if (user.status === 'blocked') throw new ApiError(403, 'Akkauntingiz bloklangan');
  if (isStaff(user) && user.twoFactorEnabled && !req.body.otp) return res.json({ need2fa: true });
  if (!(await check2FA(user, req.body.otp))) throw new ApiError(401, '2FA kodi noto‘g‘ri');
  await finishLogin(req, res, user, 'Google');
});

/** Telegram Login Widget: ma'lumot imzosi (hash) bot tokeni bilan serverda tekshiriladi */
export const telegramLogin = asyncHandler(async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new ApiError(500, 'Telegram orqali kirish sozlanmagan (backend/.env: TELEGRAM_BOT_TOKEN)');
  const { hash, ...rest } = req.body || {};
  if (!hash || !rest.id) throw new ApiError(400, 'Telegram ma‘lumoti noto‘liq');
  const check = Object.keys(rest).filter((k) => rest[k] !== undefined && rest[k] !== null).sort().map((k) => `${k}=${rest[k]}`).join('\n');
  const calc = crypto.createHmac('sha256', crypto.createHash('sha256').update(token).digest()).update(check).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(String(hash));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new ApiError(401, 'Telegram ma‘lumoti yaroqsiz');
  if (Date.now() / 1000 - Number(rest.auth_date) > 86400) throw new ApiError(401, 'Telegram sessiyasi eskirgan, qayta urinib ko‘ring');
  const tid = String(rest.id);
  let user = await User.findOne({ telegramId: tid });
  if (!user) {
    const s = await PlatformSettings.get();
    if (!s.allowRegistration) throw new ApiError(403, 'Hozircha ro‘yxatdan o‘tish yopilgan');
    user = await User.create({
      name: [rest.first_name, rest.last_name].filter(Boolean).join(' ') || rest.username || 'Telegram foydalanuvchi',
      email: `tg${tid}@telegram.invalid`, telegramId: tid, username: rest.username || '', avatar: rest.photo_url || '', role: 'user',
    });
  }
  if (user.status === 'blocked') throw new ApiError(403, 'Akkauntingiz bloklangan');
  if (isStaff(user)) throw new ApiError(403, 'Xodimlar Telegram orqali kira olmaydi');
  await finishLogin(req, res, user, 'Telegram');
});

/** Sessiyani xatosiz tekshiradi: kirgan bo'lsa foydalanuvchi, aks holda { user: null } (401 emas). Muddati o'tgan bo'lsa o'zi yangilaydi. */
export const session = asyncHandler(async (req, res) => {
  const active = (u) => u && u.status === 'active';
  try {
    const p = jwt.verify(req.cookies?.access_token, process.env.JWT_ACCESS_SECRET);
    const u = await User.findById(p.id);
    if (active(u)) return res.json({ user: u });
  } catch { /* access token yo'q yoki eskirgan */ }
  try {
    const p = jwt.verify(req.cookies?.refresh_token, process.env.JWT_REFRESH_SECRET);
    const u = await User.findById(p.id);
    if (active(u) && u.tokenVersion === p.v) { setAuthCookies(res, u); return res.json({ user: u }); }
  } catch { /* refresh token yo'q */ }
  res.json({ user: null });
});
export const refresh = asyncHandler(async (req, res) => {
  const t = req.cookies?.refresh_token;
  if (!t) throw new ApiError(401, 'Tizimga kiring');
  let p; try { p = jwt.verify(t, process.env.JWT_REFRESH_SECRET); } catch { throw new ApiError(401, 'Sessiya tugagan'); }
  const user = await User.findById(p.id);
  if (!user || user.status !== 'active' || user.tokenVersion !== p.v) throw new ApiError(401, 'Sessiya tugagan');
  setAuthCookies(res, user);
  res.json({ user });
});
export const logout = asyncHandler(async (_req, res) => { clearAuthCookies(res); res.json({ ok: true }); });
export const me = asyncHandler(async (req, res) => res.json({ user: req.user }));

export const setup2FA = asyncHandler(async (req, res) => {
  if (!isStaff(req.user)) throw new ApiError(403, '2FA faqat direktor va adminlar uchun');
  const secret = authenticator.generateSecret();
  await User.updateOne({ _id: req.user._id }, { twoFactorSecret: secret, twoFactorEnabled: false });
  const url = authenticator.keyuri(req.user.email, process.env.APP_NAME || 'Kino Platforma', secret);
  res.json({ secret, qr: await QRCode.toDataURL(url) });
});
export const enable2FA = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id).select('+twoFactorSecret');
  if (!u.twoFactorSecret || !authenticator.check(String(req.body.otp), u.twoFactorSecret)) throw new ApiError(400, 'Kod noto‘g‘ri');
  u.twoFactorEnabled = true; await u.save();
  await logActivity(req, 'update', 'User', u._id, '2FA yoqildi');
  res.json({ user: u });
});
export const disable2FA = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id).select('+twoFactorSecret');
  if (!u.twoFactorEnabled || !authenticator.check(String(req.body.otp), u.twoFactorSecret)) throw new ApiError(400, 'Kod noto‘g‘ri');
  u.twoFactorEnabled = false; u.twoFactorSecret = undefined; await u.save();
  await logActivity(req, 'update', 'User', u._id, '2FA o‘chirildi');
  res.json({ user: u });
});
