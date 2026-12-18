import mongoose from 'mongoose';
export default mongoose.model('SupportTicket', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  kind: { type: String, enum: ['support', 'report', 'contact', 'dmca'], default: 'support', index: true },
  name: { type: String, default: '', maxlength: 120 },
  contact: { type: String, default: '', maxlength: 200 },
  meta: { type: mongoose.Schema.Types.Mixed },
  subject: { type: String, required: [true, 'Mavzu majburiy'], trim: true, maxlength: 200 },
  message: { type: String, required: [true, 'Xabar majburiy'], trim: true, maxlength: 4000 },
  status: { type: String, enum: ['new', 'in_progress', 'answered', 'closed'], default: 'new', index: true },
  replies: [{ by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, message: String, at: { type: Date, default: Date.now }, _id: false }],
}, { timestamps: true, collection: 'kino_tickets' }));
