import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  title: { type: String, required: [true, 'Nomi majburiy'], trim: true, maxlength: 120 },
  slug: { type: String, unique: true, sparse: true, lowercase: true },
  description: { type: String, default: '', maxlength: 600 },
  eyebrow: { type: String, default: '', maxlength: 60 },
  icon: { type: String, default: 'collections_bookmark', maxlength: 60 },
  filmSlugs: [{ type: String }],
  published: { type: Boolean, default: true },
}, { timestamps: true, collection: 'kino_collections' });
export default mongoose.model('Collection', schema);
