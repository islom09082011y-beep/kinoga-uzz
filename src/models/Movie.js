import mongoose from 'mongoose';
import { autoCode } from '../services/codes.js';
import { contentFields, source } from './_content.js';
const schema = new mongoose.Schema({
  ...contentFields,
  category: { type: String, enum: ['film', 'anime', 'multfilm'], default: 'film', index: true },
  duration: { type: Number, default: 0 },
  videoUrl: { type: String, default: '' },
  telegramFileId: { type: String, default: '', select: false },
  telegramReady: { type: Boolean, default: false },
  telegramState: { type: String, default: '' },
  telegramError: { type: String, default: '' },
  telegramTries: { type: Number, default: 0 },
  sources: [source],
}, { timestamps: true, collection: 'kino_movies' });
autoCode(schema);
export default mongoose.model('Movie', schema);
