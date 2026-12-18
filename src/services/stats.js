const key = (d, unit) => new Date(d).toISOString().slice(0, unit === 'day' ? 10 : 7);
async function grouped(Model, { field, match, sum, since, unit }) {
  try {
    const rows = await Model.aggregate([
      { $match: { ...match, [field]: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: unit === 'day' ? '%Y-%m-%d' : '%Y-%m', date: '$' + field } }, v: sum ? { $sum: '$' + sum } : { $sum: 1 } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, r.v]));
  } catch {
    const docs = await Model.find({ ...match, [field]: { $gte: since } }).select(`${field} ${sum || ''}`).limit(200000).lean();
    const out = {};
    for (const d of docs) { const k = key(d[field], unit); out[k] = (out[k] || 0) + (sum ? d[sum] || 0 : 1); }
    return out;
  }
}
export async function daily(Model, { field = 'createdAt', match = {}, sum = null, days = 30 } = {}) {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0); since.setTime(since.getTime() - (days - 1) * 864e5);
  const map = await grouped(Model, { field, match, sum, since, unit: 'day' });
  return Array.from({ length: days }, (_, i) => { const k = key(since.getTime() + i * 864e5, 'day'); return { date: k, value: map[k] || 0 }; });
}
export async function monthly(Model, { field = 'createdAt', match = {}, sum = null, months = 12 } = {}) {
  const since = new Date(); since.setUTCDate(1); since.setUTCHours(0, 0, 0, 0); since.setUTCMonth(since.getUTCMonth() - (months - 1));
  const map = await grouped(Model, { field, match, sum, since, unit: 'month' });
  return Array.from({ length: months }, (_, i) => { const k = key(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + i, 1), 'month'); return { date: k, value: map[k] || 0 }; });
}
export const growth = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);
export const sumLast = (arr, n, offset = 0) => arr.slice(arr.length - n - offset, arr.length - offset).reduce((a, b) => a + b.value, 0);
