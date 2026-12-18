import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  siteName: { type: String, default: 'Kino Platforma' },
  logo: { type: String, default: '' },
  language: { type: String, enum: ['uz', 'ru', 'en'], default: 'uz' },
  maintenanceMode: { type: Boolean, default: false },
  allowRegistration: { type: Boolean, default: true },
  paymentInfo: { type: String, default: '', maxlength: 2000 },
  plans: [{ key: String, name: String, price: Number, days: Number, features: [String], _id: false }],
}, { timestamps: true, collection: 'kino_settings' });
schema.statics.get = async function () {
  return (await this.findOne({ key: 'main' })) || this.create({ key: 'main' });
};
export default mongoose.model('PlatformSettings', schema);
