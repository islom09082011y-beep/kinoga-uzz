import mongoose from 'mongoose';
import Counter from '../models/Counter.js';

const models = () => [mongoose.model('Movie'), mongoose.model('Series')];
export const codeTaken = async (code, exceptId) => {
  const f = { code, ...(exceptId ? { _id: { $ne: exceptId } } : {}) };
  for (const M of models()) if (await M.exists(f)) return true;
  return false;
};
// Film va seriallar uchun umumiy, takrorlanmas kod (1, 2, 3 ...)
export async function nextCode() {
  for (;;) {
    const c = await Counter.findOneAndUpdate({ _id: 'content' }, { $inc: { seq: 1 } }, { upsert: true, new: true });
    if (!(await codeTaken(c.seq))) return c.seq;
  }
}
export async function backfillCodes() {
  for (const M of models()) {
    const docs = await M.find({ $or: [{ code: { $exists: false } }, { code: null }] }).sort('createdAt').select('_id');
    for (const d of docs) await M.updateOne({ _id: d._id }, { code: await nextCode() });
    const noSlug = await M.find({ $or: [{ slug: { $exists: false } }, { slug: null }, { slug: '' }] }).select('title');
    for (const d of noSlug) await M.updateOne({ _id: d._id }, { slug: await uniqueSlug(d.title, d._id) });
  }
}
const MAP = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'j',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'x',ц:'ts',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'yu',я:'ya',ў:'o',қ:'q',ғ:'g',ҳ:'h' };
export const slugify = (t = '') => String(t).toLowerCase().replace(/[а-яёўқғҳ]/g, (c) => MAP[c] ?? '').replace(/[ʻʼ’‘'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'kino';
// Film/serial uchun takrorlanmas slug (URL uchun): nom, nom-2, nom-3 ...
export async function uniqueSlug(title, exceptId) {
  const base = slugify(title);
  for (let i = 1; ; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    const f = { slug: s, ...(exceptId ? { _id: { $ne: exceptId } } : {}) };
    let used = false;
    for (const M of models()) if (await M.exists(f)) used = true;
    if (!used) return s;
  }
}
// Mongoose: validatsiyadan o'tgandan so'ng kod va slug beriladi
export const autoCode = (schema) => schema.pre('save', async function () {
  if (!this.code) this.code = await nextCode();
  if (!this.slug) this.slug = await uniqueSlug(this.title, this._id);
});
