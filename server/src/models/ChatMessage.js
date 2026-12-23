import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  match: { type: String, ref: 'Match', required: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  text: { type: String, required: true, maxlength: 300 },
}, { timestamps: true });
schema.index({ user: 1, createdAt: -1 });
export default mongoose.model('ChatMessage', schema);
