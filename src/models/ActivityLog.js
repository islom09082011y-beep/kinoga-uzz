import mongoose from 'mongoose';
export default mongoose.model('ActivityLog', new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  actorName: String,
  actorRole: String,
  action: { type: String, required: true },
  entity: String,
  entityId: String,
  details: String,
  result: { type: String, enum: ['success', 'failed'], default: 'success' },
  ip: String,
}, { timestamps: true, collection: 'kino_activity' }));
