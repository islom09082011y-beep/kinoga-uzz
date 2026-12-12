import { ApiError, asyncHandler, escapeRegex } from '../utils/helpers.js';
import { logActivity } from '../services/activity.js';
import { clearFilmCache } from '../services/filmMapper.js';

const BLOCKED = ['_id', '__v', 'createdAt', 'updatedAt', 'views', 'ratingAvg', 'ratingCount'];
const clean = (body, { pick, omit = [] }) => {
  const out = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (pick ? !pick.includes(k) : [...BLOCKED, ...omit].includes(k)) continue;
    out[k] = v;
  }
  return out;
};

export function crud(Model, o = {}) {
  const { entity = Model.modelName, search = [], filters = [], populate = '', sort = '-createdAt', label = (d) => d.title || d.name || d._id, beforeSave, afterSave, afterRemove } = o;
  const pop = (q) => (populate ? q.populate(populate) : q);
  const after = (d, req) => (clearFilmCache(), afterSave ? Promise.resolve(afterSave(d, req)).catch((e) => console.error('afterSave:', e.message)) : undefined);
  return {
    list: asyncHandler(async (req, res) => {
      const page = Math.max(1, +req.query.page || 1), limit = Math.min(100, +req.query.limit || 20);
      const f = {};
      filters.forEach((k) => { if (req.query[k] !== undefined && req.query[k] !== '') f[k] = req.query[k]; });
      if (req.query.q && search.length) f.$or = search.map((s) => ({ [s]: { $regex: escapeRegex(req.query.q), $options: 'i' } }));
      const [items, total] = await Promise.all([
        pop(Model.find(f)).sort(sort).skip((page - 1) * limit).limit(limit),
        Model.countDocuments(f),
      ]);
      res.json({ items, total, page, pages: Math.ceil(total / limit) || 1 });
    }),
    get: asyncHandler(async (req, res) => {
      const d = await pop(Model.findById(req.params.id));
      if (!d) throw new ApiError(404, 'Topilmadi');
      res.json(d);
    }),
    create: asyncHandler(async (req, res) => {
      const data = clean(req.body, o);
      if (beforeSave) await beforeSave(data, null, req);
      const d = await Model.create(data);
      await after(d, req);
      await logActivity(req, 'create', entity, d._id, `Yaratildi: ${label(d)}`);
      res.status(201).json((populate ? await d.populate(populate) : d));
    }),
    update: asyncHandler(async (req, res) => {
      const d = await Model.findById(req.params.id);
      if (!d) throw new ApiError(404, 'Topilmadi');
      const data = clean(req.body, o);
      if (beforeSave) await beforeSave(data, d, req);
      const changed = Object.keys(data).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(data[k]));
      d.set(data);
      await d.save();
      await after(d, req);
      await logActivity(req, 'update', entity, d._id, `Tahrirlandi: ${label(d)} (${changed.join(', ') || 'o‘zgarish yo‘q'})`);
      res.json((populate ? await d.populate(populate) : d));
    }),
    remove: asyncHandler(async (req, res) => {
      const d = await Model.findById(req.params.id);
      if (!d) throw new ApiError(404, 'Topilmadi');
      await d.deleteOne();
      clearFilmCache();
      if (afterRemove) await afterRemove(d);
      await logActivity(req, 'delete', entity, d._id, `O‘chirildi: ${label(d)}`);
      res.json({ ok: true });
    }),
  };
}
