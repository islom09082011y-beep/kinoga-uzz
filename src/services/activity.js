import ActivityLog from '../models/ActivityLog.js';
export async function logActivity(req, action, entity, entityId, details = '', result = 'success', actorOverride) {
  try {
    const u = actorOverride || req.user;
    await ActivityLog.create({
      actor: u?._id, actorName: u?.name, actorRole: u?.role,
      action, entity, entityId: entityId ? String(entityId) : undefined, details, result, ip: req.ip,
    });
  } catch (e) { console.error('Log xatosi:', e.message); }
}
