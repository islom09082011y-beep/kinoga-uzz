import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  series: { type: mongoose.Schema.Types.ObjectId, ref: 'Series', required: [true, 'Serial tanlang'], index: true },
  number: { type: Number, required: [true, 'Mavsum raqami majburiy'], min: 1 },
  title: { type: String, default: '' },
}, { timestamps: true, collection: 'kino_seasons' });
schema.index({ series: 1, number: 1 }, { unique: true });
export default mongoose.model('Season', schema);
