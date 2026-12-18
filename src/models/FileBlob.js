import mongoose from 'mongoose';
// Rasm, avatar, PDF, subtitr fayllari BAZADA saqlanadi: Render kabi "doimiy disksiz" hostinglarda server qayta ishga tushsa ham yo'qolmaydi.
export default mongoose.model('FileBlob', new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  type: { type: String, required: true },
  size: Number,
  data: { type: Buffer, required: true },
}, { timestamps: true, collection: 'kino_files' }));
