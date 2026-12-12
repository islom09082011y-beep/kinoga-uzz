import mongoose from 'mongoose';
import { autoCode } from '../services/codes.js';
import { contentFields } from './_content.js';
const schema = new mongoose.Schema({
  ...contentFields,
  category: { type: String, enum: ['serial', 'anime', 'multfilm'], default: 'serial', index: true },
}, { timestamps: true, collection: 'kino_series' });
autoCode(schema);
export default mongoose.model('Series', schema);
