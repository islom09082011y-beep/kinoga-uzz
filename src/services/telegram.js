import fs from 'fs';
import path from 'path';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';
import Season from '../models/Season.js';
import Episode from '../models/Episode.js';
import { ApiError, escapeRegex } from '../utils/helpers.js';
import { tgFetch, FormData, netCode, NET_HELP } from './tgnet.js';
import { VIDEO_DIR } from '../config/paths.js';

const token = () => process.env.TELEGRAM_BOT_TOKEN;
export const telegramEnabled = () => !!token();
// Katta fayllar (2 GB gacha) uchun o'z serveringizdagi Bot API manzili: TELEGRAM_API_BASE=http://localhost:8081
const base = () => (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const limitBytes = () => (+process.env.TELEGRAM_MAX_UPLOAD_MB || (process.env.TELEGRAM_API_BASE ? 1990 : 49)) * 1024 * 1024;
export const storageChat = () => process.env.TELEGRAM_STORAGE_CHAT_ID || (process.env.TELEGRAM_ADMIN_IDS || '').split(',')[0].trim() || '';
const esc = (s = '') => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const site = () => (process.env.CLIENT_URL || '').split(',')[0].trim();
const httpsSite = () => (/^https:\/\//.test(site()) ? site() : '');

export async function tg(method, body = {}) {
  let r;
  try { r = await tgFetch(`${base()}/bot${token()}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch (e) { const err = new Error(`ulanish xatosi (${netCode(e) || e.message})`); err.net = true; throw err; }
  const j = await r.json().catch(() => null);
  if (!j) throw new Error(`Telegram javobi tushunarsiz (HTTP ${r.status})`);
  if (!j.ok) throw new Error(j.description || 'Telegram xatosi');
  return j.result;
}
let me = null, lastErr = '';
export async function botInfo() {
  if (!telegramEnabled()) return null;
  try { me = me || (await tg('getMe')); lastErr = ''; } catch (e) { me = null; lastErr = e.net ? NET_HELP : e.message; }
  return me;
}
// Ulanish xatolari konsolni to'ldirib yubormasligi uchun: bir marta yoziladi, keyin 5 daqiqada bir marta
const net = { down: false, last: 0 };
const netLog = (what, e) => {
  if (!e.net) return console.error(`${what}: ${e.message}`);
  if (!net.down || Date.now() - net.last > 300_000) { console.error(`⚠️ ${what}: ${e.message}\n   ${NET_HELP}`); net.last = Date.now(); }
  net.down = true;
};
const netOk = () => { if (net.down) { net.down = false; console.log('✅ Telegram bilan aloqa tiklandi'); } };
export const deepLink = (kind, id) => (process.env.TELEGRAM_BOT_USERNAME ? `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${kind === 'Series' ? 's' : 'm'}_${id}` : '');
export const say = (chat_id, text, extra = {}) => tg('sendMessage', { chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

// ---------- Panel uchun holat va tekshiruv ----------
export async function tgStatusInfo() {
  const info = await botInfo();
  return { configured: telegramEnabled(), connected: !!info, error: info ? '' : lastErr, username: info?.username || process.env.TELEGRAM_BOT_USERNAME || '', storage: !!storageChat(), bigFiles: !!process.env.TELEGRAM_API_BASE, limitMb: Math.round(limitBytes() / 1048576) };
}
export async function sendTestToStorage() {
  if (!telegramEnabled()) throw new ApiError(400, 'Bot sozlanmagan: backend/.env ga TELEGRAM_BOT_TOKEN yozing');
  if (!storageChat()) throw new ApiError(400, 'Saqlash joyi ko‘rsatilmagan: backend/.env ga TELEGRAM_STORAGE_CHAT_ID yozing');
  try { await say(storageChat(), '✅ Panel va bot muvaffaqiyatli ulandi. Yuklangan videolar shu yerga saqlanadi.'); }
  catch (e) {
    if (e.net) throw new ApiError(400, NET_HELP);
    throw new ApiError(400, `Bot saqlash joyiga yoza olmayapti (${e.message}). Botga bir marta /start yuboring yoki botni kanalga admin qiling.`);
  }
}

/** Panelga yuklangan videoni botga saqlaydi (Telegram file_id olinadi). Foydalanuvchi keyin kod bilan oladi. */
export async function pushVideoToTelegram(Model, id) {
  if (!telegramEnabled()) return;
  const set = (o) => Model.updateOne({ _id: id }, o);
  try {
    const doc = await Model.findById(id).select('title number videoUrl');
    if (!doc?.videoUrl?.startsWith('/uploads/videos/')) return;
    const file = path.join(VIDEO_DIR, path.basename(doc.videoUrl));
    const st = await fs.promises.stat(file).catch(() => null);
    if (!st) return void (await set({ telegramState: 'failed', telegramError: 'Video fayli serverda topilmadi', telegramTries: 99 }));
    if (st.size > limitBytes()) return void (await set({ telegramState: 'too_big', telegramError: `Fayl ${Math.round(st.size / 1048576)} MB, chegara ${Math.round(limitBytes() / 1048576)} MB` }));
    const chat = storageChat();
    if (!chat) return void (await set({ telegramState: 'no_chat', telegramError: '' }));
    await set({ telegramState: 'sending', telegramError: '' });
    const fd = new FormData();
    fd.append('chat_id', String(chat)); fd.append('supports_streaming', 'true');
    fd.append('caption', `📥 ${doc.title || `${doc.number}-qism`}`);
    const blob = fs.openAsBlob ? await fs.openAsBlob(file) : new Blob([await fs.promises.readFile(file)]);
    fd.append('video', blob, path.basename(file));
    let r;
    try { r = await tgFetch(`${base()}/bot${token()}/sendVideo`, { method: 'POST', body: fd }); }
    catch (e) { const err = new Error(`ulanish xatosi (${netCode(e) || e.message})`); err.net = true; throw err; }
    const j = await r.json().catch(() => null);
    if (!j?.ok) throw new Error(j?.description || `Telegram javobi tushunarsiz (HTTP ${r.status})`);
    const fid = j.result.video?.file_id || j.result.document?.file_id;
    netOk();
    await set({ telegramFileId: fid, telegramReady: true, telegramState: 'ready', telegramError: '', telegramTries: 0 });
  } catch (e) {
    netLog('Videoni botga saqlash', e);
    const hint = e.net ? 'Telegram serveriga ulanib bo‘lmadi (VPN yoki proksi kerak). Avtomatik qayta uriniladi.' : e.message;
    await set({ telegramState: 'failed', telegramError: hint, $inc: { telegramTries: 1 } }).catch(() => {});
  }
}
// Muvaffaqiyatsiz yuborishlarni vaqti-vaqti bilan qayta urinadi (internet/VPN tiklanganda o'zi ketadi)
export async function retryFailedPushes() {
  if (!telegramEnabled()) return;
  for (const Model of [Movie, Episode]) {
    const docs = await Model.find({ telegramState: 'failed', videoUrl: /^\/uploads\/videos\//, $or: [{ telegramTries: { $exists: false } }, { telegramTries: { $lt: 8 } }] }).limit(2).select('_id');
    for (const d of docs) await pushVideoToTelegram(Model, d._id);
  }
}
export async function startTelegramJobs() {
  if (!telegramEnabled()) return;
  // Server o'chib qolganda "yuborilmoqda" bo'lib qolgan yozuvlarni qayta urinish uchun belgilaymiz
  for (const Model of [Movie, Episode]) await Model.updateMany({ telegramState: 'sending' }, { telegramState: 'failed' }).catch(() => {});
  setInterval(() => retryFailedPushes().catch((e) => console.error('Qayta yuborish:', e.message)), 120_000);
}

// ---------- Foydalanuvchi boti ----------
const WELCOME = () => `🎬 <b>Kino Platforma</b> botiga xush kelibsiz!\n\nBu yerda kinolarni o‘zbek tilida to‘g‘ridan-to‘g‘ri Telegramning o‘zida tomosha qilasiz. Ro‘yxatdan o‘tish, login yoki parol <b>shart emas</b>.\n\n<b>Qanday foydalanish:</b>\n1️⃣ Kino <b>kodini</b> yuboring — masalan: <code>125</code>\n2️⃣ Yoki film yoki serial <b>nomini</b> yozing\n3️⃣ Kino shu zahoti shu yerga keladi 🍿${httpsSite() ? `\n\n🌐 Sayt: ${httpsSite()}` : ''}`;
const NOT_FOUND = (code) => `❌ <b>${code}</b> kodli kino topilmadi.\nKodni tekshirib qayta yuboring yoki kino nomini yozing.`;

async function deliver(chat, doc, title, kind, id, premium) {
  const link = httpsSite() ? `\n🌐 ${httpsSite()}/title/${kind}/${id}` : '';
  if (premium) return say(chat, `👑 <b>${esc(title)}</b> — Premium kontent, uni faqat saytda tomosha qilish mumkin.${link}`);
  if (!doc.telegramFileId) return say(chat, `⏳ <b>${esc(title)}</b> hozircha botga yuklanmagan. Tez orada qo‘shiladi.${link}`);
  return tg('sendVideo', { chat_id: chat, video: doc.telegramFileId, caption: `🎬 ${title}${doc.code ? `\n🔢 Kod: ${doc.code}` : ''}`, protect_content: true, supports_streaming: true });
}
async function sendMovie(chat, id) {
  const c = await Movie.findOne({ _id: id, status: 'published' }).select('+telegramFileId title code isPremium').lean();
  return c ? deliver(chat, c, c.title, 'movie', c._id, c.isPremium) : say(chat, 'Bu kino topilmadi yoki hozir tomoshadan chiqarilgan.');
}
async function sendEpisode(chat, id) {
  const ep = await Episode.findById(id).select('+telegramFileId number series').lean();
  const s = ep && (await Series.findOne({ _id: ep.series, status: 'published' }).select('title code isPremium').lean());
  if (!s) return say(chat, 'Bu qism topilmadi yoki hozir tomoshadan chiqarilgan.');
  return deliver(chat, { ...ep, code: s.code }, `${s.title} — ${ep.number}-qism`, 'series', s._id, s.isPremium);
}
async function sendSeries(chat, id) {
  const s = await Series.findOne({ _id: id, status: 'published' }).select('title code').lean();
  if (!s) return say(chat, 'Bu serial topilmadi yoki hozir tomoshadan chiqarilgan.');
  const [seasons, eps] = await Promise.all([Season.find({ series: id }).sort('number').select('number').lean(), Episode.find({ series: id }).sort('number').limit(60).select('number season').lean()]);
  const rows = eps.map((e) => ({ text: `${seasons.find((x) => String(x._id) === String(e.season))?.number || '?'}-mavsum ${e.number}-qism`, callback_data: `e:${e._id}` }));
  const kb = []; for (let i = 0; i < rows.length; i += 2) kb.push(rows.slice(i, i + 2));
  return say(chat, `📺 <b>${esc(s.title)}</b>${s.code ? ` (kod: ${s.code})` : ''}\n${kb.length ? 'Qaysi qismni ko‘rmoqchisiz?' : 'Qismlar hali qo‘shilmagan.'}`, kb.length ? { reply_markup: { inline_keyboard: kb } } : {});
}
async function handleCode(chat, code) {
  tg('sendChatAction', { chat_id: chat, action: 'upload_video' }).catch(() => {});
  const [mv, sr] = await Promise.all([
    Movie.findOne({ code, status: 'published' }).select('+telegramFileId title code isPremium').lean(),
    Series.findOne({ code, status: 'published' }).select('_id').lean(),
  ]);
  if (mv) return deliver(chat, mv, mv.title, 'movie', mv._id, mv.isPremium);
  if (sr) return sendSeries(chat, sr._id);
  return say(chat, NOT_FOUND(code));
}
async function handleMessage(m) {
  const chat = m.chat.id, text = (m.text || '').trim();
  if (/^\/(start|help)\b/i.test(text)) {
    const mt = /^([ms])_([a-f0-9]{24})$/.exec(text.split(/\s+/)[1] || '');
    if (mt) return mt[1] === 'm' ? sendMovie(chat, mt[2]) : sendSeries(chat, mt[2]);
    return say(chat, WELCOME());
  }
  if (!text || text.startsWith('/')) return say(chat, 'Kino <b>kodini</b> yoki <b>nomini</b> yozing. Masalan: <code>125</code>');
  if (/^\d{1,9}$/.test(text)) return handleCode(chat, Number(text));
  const re = { $regex: escapeRegex(text), $options: 'i' };
  const [ms, ss] = await Promise.all([Movie.find({ status: 'published', title: re }).limit(6).select('title year code').lean(), Series.find({ status: 'published', title: re }).limit(6).select('title year code').lean()]);
  const rows = [...ms.map((x) => [{ text: `🎬 ${x.title}${x.year ? ` (${x.year})` : ''} • kod ${x.code ?? ''}`, callback_data: `m:${x._id}` }]), ...ss.map((x) => [{ text: `📺 ${x.title}${x.year ? ` (${x.year})` : ''} • kod ${x.code ?? ''}`, callback_data: `s:${x._id}` }])];
  return say(chat, rows.length ? `🔎 «${esc(text)}» bo‘yicha topilganlar:` : `🔎 «${esc(text)}» bo‘yicha hech narsa topilmadi.\nBoshqacha yozib ko‘ring yoki kino kodini yuboring.`, rows.length ? { reply_markup: { inline_keyboard: rows } } : {});
}
async function handle(u) {
  if (u.message) return handleMessage(u.message);
  if (u.callback_query) {
    const q = u.callback_query; const [k, id] = (q.data || '').split(':');
    tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
    if (!/^[a-f0-9]{24}$/.test(id || '')) return;
    const chat = q.message.chat.id;
    return k === 's' ? sendSeries(chat, id) : k === 'e' ? sendEpisode(chat, id) : sendMovie(chat, id);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function startBot() {
  if (!telegramEnabled()) return console.log('ℹ️ Telegram bot o‘chiq (TELEGRAM_BOT_TOKEN kiritilmagan)');
  let info;
  for (;;) {
    try { info = await tg('getMe'); me = info; break; }
    catch (e) {
      if (!e.net) return console.error(`❌ Telegram token noto‘g‘ri yoki bot o‘chirilgan (${e.message}). TELEGRAM_BOT_TOKEN ni tekshiring.`);
      netLog('Telegramga ulanib bo‘lmadi (server ishlashda davom etadi, ulanish tiklanganda bot o‘zi yoqiladi)', e);
      await sleep(10_000);
    }
  }
  netOk();
  console.log(`🤖 Telegram bot ishlayapti: @${info.username}${process.env.TELEGRAM_API_BASE ? ` (${process.env.TELEGRAM_API_BASE})` : ''}`);
  if (!process.env.TELEGRAM_BOT_USERNAME) process.env.TELEGRAM_BOT_USERNAME = info.username;
  await tg('deleteWebhook').catch(() => {});
  await tg('setMyCommands', { commands: [{ command: 'start', description: 'Botni boshlash' }, { command: 'help', description: 'Qanday foydalanish' }] }).catch(() => {});
  const pollSec = Math.max(1, +process.env.TELEGRAM_POLL_TIMEOUT || 10); // qisqa so'rovlar: provayder uzoq ulanishlarni uzib qo'ysa ham ishlaydi
  let offset = 0, delay = 2000;
  (async () => {
    for (;;) {
      try {
        const ups = await tg('getUpdates', { offset, timeout: pollSec, allowed_updates: ['message', 'callback_query'] });
        netOk(); delay = 2000;
        for (const u of ups) {
          offset = u.update_id + 1;
          handle(u).catch(async (e) => {
            netLog('Bot xatosi', e);
            const chat = u.message?.chat.id || u.callback_query?.message?.chat.id;
            if (chat) await say(chat, 'Kechirasiz, hozir kinoni yuborib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.').catch(() => {});
          });
        }
      } catch (e) {
        if (/Conflict/i.test(e.message)) console.error('⚠️ Bot ikki joyda ishlayapti. Boshqa terminalda ochiq backendni yoping.');
        else netLog('Telegram polling', e);
        await sleep(delay); delay = Math.min(delay * 2, 30_000);
      }
    }
  })();
}
