import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User, { PERMISSIONS } from '../models/User.js';
import Genre from '../models/Genre.js';
import PlatformSettings from '../models/PlatformSettings.js';

const friendly = (e) => {
  const m = String(e.message || e);
  if (/ECONNREFUSED|ServerSelection|ENOTFOUND|timed out/i.test(m)) return 'MongoDB ga ulanib bo‘lmadi. MongoDB ishlab turganini va backend/.env dagi MONGO_URI to‘g‘riligini tekshiring.';
  if (e.code === 11000) return `Bu ma’lumot allaqachon mavjud (${Object.keys(e.keyValue || {}).join(', ')}). Seedni qayta ishga tushirish xavfsiz — mavjudlari o‘tkazib yuboriladi.`;
  return m;
};
async function main() {
  if (!process.env.MONGO_URI) throw new Error('backend/.env faylida MONGO_URI yo‘q');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  await User.init();
  const email = (process.env.DIRECTOR_EMAIL || '').toLowerCase();
  if (!email || !process.env.DIRECTOR_PASSWORD) throw new Error('DIRECTOR_EMAIL va DIRECTOR_PASSWORD backend/.env da bo‘lishi kerak');
  if (!(await User.findOne({ role: 'director' }))) {
    await User.create({ name: process.env.DIRECTOR_NAME || 'Direktor', email, password: await bcrypt.hash(process.env.DIRECTOR_PASSWORD, 12), role: 'director' });
    console.log('✅ Direktor yaratildi:', email);
  } else console.log('ℹ️ Direktor allaqachon mavjud');
  if (process.argv.includes('--reset')) {
    // .env dagi parollarni qayta o'rnatadi (parol .env da tirnoq ichida bo'lishi kerak: "Parol#123")
    const set = async (em, pw) => { if (em && pw) { const r = await User.updateOne({ email: em }, { password: await bcrypt.hash(pw, 12), status: 'active', loginAttempts: 0, $unset: { lockUntil: 1 } }); if (r.matchedCount) console.log('🔑 Parol yangilandi:', em); } };
    await set(email, process.env.DIRECTOR_PASSWORD); await set((process.env.TEMP_ADMIN_EMAIL || '').toLowerCase(), process.env.TEMP_ADMIN_PASSWORD);
  }
  const ta = (process.env.TEMP_ADMIN_EMAIL || '').toLowerCase();
  if (ta && process.env.TEMP_ADMIN_PASSWORD) {
    if (!(await User.findOne({ email: ta }))) {
      await User.create({ name: 'Admin', email: ta, password: await bcrypt.hash(process.env.TEMP_ADMIN_PASSWORD, 12), role: 'admin', permissions: PERMISSIONS });
      console.log('✅ Admin yaratildi:', ta);
    } else console.log('ℹ️ Admin allaqachon mavjud:', ta);
  }
  for (const name of ['Jangari', 'Drama', 'Fantastika', 'Komediya', 'Triller', 'Qo‘rqinchli', 'Romantik', 'Sarguzasht', 'Hujjatli', 'Oilaviy']) {
    if (!(await Genre.findOne({ name }))) await Genre.create({ name });
  }
  const s = await PlatformSettings.get();
  if (!s.plans.length) {
    s.plans = [
      { key: 'monthly', name: '1 oylik Premium', price: 30000, days: 30, features: ['Barcha Premium kontent', 'Reklamasiz', 'Yuqori sifat'] },
      { key: 'quarterly', name: '3 oylik Premium', price: 80000, days: 90, features: ['Barcha Premium kontent', 'Reklamasiz', 'Yuqori sifat'] },
      { key: 'yearly', name: '1 yillik Premium', price: 280000, days: 365, features: ['Barcha Premium kontent', 'Reklamasiz', 'Yuqori sifat'] },
    ];
    await s.save();
  }
  console.log('✅ Tayyor! Endi: npm run dev');
}
main().then(() => mongoose.disconnect()).catch(async (e) => { console.error('❌', friendly(e)); await mongoose.disconnect().catch(() => {}); process.exitCode = 1; });
