import mongoose from 'mongoose';
export default mongoose.model('Comment', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['Movie', 'Series'], required: true },
  target: { type: mongoose.Schema.Types.ObjectId, refPath: 'kind', required: true, index: true },
  text: { type: String, required: [true, 'Izoh matni majburiy'], trim: true, minlength: [2, 'Izoh juda qisqa'], maxlength: [2000, 'Izoh 2000 belgidan oshmasligi kerak'] },
  edited: { type: Boolean, default: false },
  hidden: { type: Boolean, default: false },
  reported: { type: Boolean, default: false },
}, { timestamps: true, collection: 'kino_comments' }));
