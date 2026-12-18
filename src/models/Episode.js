import mongoose from 'mongoose';
import { track, source } from './_content.js';
const schema = new mongoose.Schema({
  series: { type: mongoose.Schema.Types.ObjectId, ref: 'Series', required: true, index: true },
  season: { type: mongoose.Schema.Types.ObjectId, ref: 'Season', required: [true, 'Mavsum tanlang'], index: true },
  number: { type: Number, required: [true, 'Qism raqami majburiy'], min: 1 },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  duration: { type: Number, default: 0 },
  videoUrl: { type: String, required: [true, 'Video manbasi majburiy'] },
  sources: [source],
  telegramFileId: { type: String, default: '', select: false },
  telegramReady: { type: Boolean, default: false },
  telegramState: { type: String, default: '' },
  telegramError: { type: String, default: '' },
  telegramTries: { type: Number, default: 0 },
  audios: [track],
  subtitles: [track],
}, { timestamps: true, collection: 'kino_episodes' });
schema.index({ season: 1, number: 1 }, { unique: true });
export default mongoose.model('Episode', schema);
