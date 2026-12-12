import mongoose from 'mongoose';
export default mongoose.model('View', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  kind: { type: String, enum: ['Movie', 'Series'] },
  content: { type: mongoose.Schema.Types.ObjectId, index: true },
  genres: [mongoose.Schema.Types.ObjectId],
  seconds: { type: Number, default: 0 },
}, { timestamps: true, collection: 'kino_views' }));
