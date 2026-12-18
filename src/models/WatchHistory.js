import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['Movie', 'Series'], required: true },
  content: { type: mongoose.Schema.Types.ObjectId, required: true },
  at: { type: Date, default: Date.now },
}, { collection: 'kino_history' });
schema.index({ user: 1, kind: 1, content: 1 }, { unique: true });
export default mongoose.model('WatchHistory', schema);
