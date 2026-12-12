import License from '../models/License.js';
import Movie from '../models/Movie.js';
import Series from '../models/Series.js';

// Litsenziya muddati tugagan kontentni avtomatik tomoshadan chiqaradi
export async function enforceLicenses() {
  const expired = await License.find({ status: 'active', endDate: { $lt: new Date() } });
  for (const l of expired) {
    l.status = 'expired';
    await l.save();
    const M = l.kind === 'Series' ? Series : Movie;
    const stillValid = await License.exists({ content: l.content, status: 'active', endDate: { $gte: new Date() } });
    if (!stillValid) {
      await M.updateOne({ _id: l.content, status: 'published' }, { status: 'expired' });
    }
  }
  return expired.length;
}
export function startLicenseJob() {
  enforceLicenses().catch(console.error);
  setInterval(() => enforceLicenses().catch(console.error), 10 * 60 * 1000);
}
export async function hasValidLicense(kind, id) {
  const now = new Date();
  return License.exists({
    kind, content: id, status: 'active', startDate: { $lte: now }, endDate: { $gte: now },
    territories: { $in: ['UZ', 'ALL', 'WORLD'] },
  });
}
