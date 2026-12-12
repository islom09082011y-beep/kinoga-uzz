import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['Movie', 'Series'], required: true },
  target: { type: mongoose.Schema.Types.ObjectId, refPath: 'kind', required: true, index: true },
  rating: { type: Number, min: 1, max: 10, required: [true, 'Reyting majburiy'] },
  comment: { type: String, default: '', maxlength: 2000, trim: true },
  hidden: { type: Boolean, default: false },
  reported: { type: Boolean, default: false },
}, { timestamps: true, collection: 'kino_reviews' });
schema.index({ user: 1, kind: 1, target: 1 }, { unique: true });
export default mongoose.model('Review', schema);
