import mongoose from 'mongoose';
export default mongoose.model('Payment', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription' },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'UZS' },
  method: { type: String, default: 'manual' },
  status: { type: String, enum: ['pending', 'paid', 'rejected'], default: 'pending', index: true },
  paidAt: Date,
}, { timestamps: true, collection: 'kino_payments' }));
