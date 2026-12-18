import mongoose from 'mongoose';
export default mongoose.model('Subscription', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  plan: { type: String, required: true },
  planName: String,
  status: { type: String, enum: ['pending', 'active', 'expired', 'cancelled'], default: 'pending' },
  startDate: Date,
  endDate: Date,
}, { timestamps: true, collection: 'kino_subscriptions' }));
