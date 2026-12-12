import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  name: { type: String, required: [true, 'Janr nomi majburiy'], unique: true, trim: true },
  slug: { type: String, unique: true, lowercase: true },
  description: { type: String, default: '' },
}, { timestamps: true, collection: 'kino_genres' });
schema.pre('validate', function (next) {
  if (this.name) this.slug = this.name.toLowerCase().replace(/[‘’'`]/g, '').replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '');
  next();
});
export default mongoose.model('Genre', schema);
