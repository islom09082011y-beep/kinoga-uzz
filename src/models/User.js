import mongoose from 'mongoose';
export const PERMISSIONS = ['movies', 'series', 'genres', 'reviews', 'licenses', 'tickets'];
const schema = new mongoose.Schema({
  name: { type: String, required: [true, 'Ism majburiy'], trim: true, minlength: 2, maxlength: 80 },
  email: { type: String, required: [true, 'Email majburiy'], unique: true, lowercase: true, trim: true, match: [/^\S+@\S+\.\S+$/, 'Email noto‘g‘ri'] },
  password: { type: String, select: false, minlength: 8 },
  googleId: { type: String, index: true, sparse: true },
  telegramId: { type: String, index: true, sparse: true },
  username: { type: String, default: '', trim: true, maxlength: 40 },
  phone: { type: String, default: '', trim: true, maxlength: 20 },
  genres: [{ type: String, maxlength: 40 }],
  notify: { telegram: { type: Boolean, default: true }, sms: { type: Boolean, default: false }, episodes: { type: Boolean, default: true } },
  avatar: { type: String, default: '' },
  role: { type: String, enum: ['director', 'admin', 'user'], default: 'user', index: true },
  permissions: [{ type: String, enum: PERMISSIONS }],
  status: { type: String, enum: ['active', 'blocked'], default: 'active' },
  isPremium: { type: Boolean, default: false },
  premiumUntil: Date,
  favorites: [{ kind: { type: String, enum: ['Movie', 'Series'] }, item: mongoose.Schema.Types.ObjectId, _id: false }],
  telegramChatId: { type: String, index: true, sparse: true },
  telegramLinkCode: { type: String, select: false },
  telegramLinkExpires: { type: Date, select: false },
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret: { type: String, select: false },
  loginAttempts: { type: Number, default: 0 },
  lockUntil: Date,
  lastLogin: Date,
  tokenVersion: { type: Number, default: 0 },
}, { timestamps: true, collection: 'kino_users' });
// Telefon/Telegram orqali ochilgan hisoblarga ichki (.invalid) email beriladi — mijozga ko'rsatilmaydi
export const isSyntheticEmail = (e = '') => /\.invalid$/i.test(e);
schema.set('toJSON', {
  transform: (_d, r) => {
    delete r.password; delete r.twoFactorSecret; delete r.__v; delete r.loginAttempts; delete r.lockUntil; delete r.tokenVersion;
    delete r.telegramLinkCode; delete r.telegramLinkExpires;
    r.provider = r.googleId ? 'google' : r.telegramId ? 'telegram' : undefined;
    r.hasPassword = undefined;
    const synthetic = isSyntheticEmail(r.email);
    r.identifier = (!synthetic && r.email) || r.phone || (r.username ? `@${r.username}` : r.telegramId ? `tg:${r.telegramId}` : '');
    if (synthetic) r.email = '';
    delete r.googleId; delete r.telegramId;
    return r;
  },
});
export default mongoose.model('User', schema);
