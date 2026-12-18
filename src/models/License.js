import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  kind: { type: String, enum: ['Movie', 'Series'], required: [true, 'Kontent turi majburiy'] },
  content: { type: mongoose.Schema.Types.ObjectId, refPath: 'kind', required: [true, 'Kontent tanlang'], index: true },
  owner: { type: String, required: [true, 'Huquq egasi majburiy'], trim: true },
  documentUrl: { type: String, default: '' },
  startDate: { type: Date, required: [true, 'Boshlanish sanasi majburiy'] },
  endDate: { type: Date, required: [true, 'Tugash sanasi majburiy'] },
  territories: [{ type: String, uppercase: true }],
  commercialUse: { type: Boolean, default: false },
  status: { type: String, enum: ['active', 'expired', 'revoked'], default: 'active', index: true },
}, { timestamps: true, collection: 'kino_licenses' });
schema.pre('validate', function (next) {
  // Faqat sana kiritilgan bo'lsa (00:00), litsenziya o'sha kunning OXIRIGACHA amal qiladi
  if (this.endDate && this.endDate.getUTCHours() === 0 && this.endDate.getUTCMinutes() === 0 && this.endDate.getUTCSeconds() === 0 && this.endDate.getUTCMilliseconds() === 0) this.endDate = new Date(this.endDate.getTime() + 86400000 - 1);
  if (this.startDate && this.endDate && this.endDate <= this.startDate) this.invalidate('endDate', 'Tugash sanasi boshlanishdan keyin bo‘lishi kerak');
  next();
});
export default mongoose.model('License', schema);
