import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['Movie', 'Series'], required: true },
  content: { type: mongoose.Schema.Types.ObjectId, required: true },
  episode: { type: mongoose.Schema.Types.ObjectId, ref: 'Episode', default: null },
  position: { type: Number, default: 0 },
  season: { type: Number, default: 0 },
  episodeNo: { type: Number, default: 0 },
  duration: { type: Number, default: 0 },
}, { timestamps: true, collection: 'kino_progress' });
schema.index({ user: 1, kind: 1, content: 1, episode: 1 }, { unique: true });
export default mongoose.model('WatchProgress', schema);
