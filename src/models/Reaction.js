import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['Movie', 'Series'], required: true },
  target: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  value: { type: String, enum: ['like', 'dislike'], required: true },
}, { timestamps: true, collection: 'kino_reactions' });
schema.index({ user: 1, kind: 1, target: 1 }, { unique: true });
export default mongoose.model('Reaction', schema);
