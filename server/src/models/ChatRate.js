import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  timestamps: { type: [Date], default: [] },
  allowed: { type: Boolean, default: true },
}, { versionKey: false, timestamps: true });
schema.index({ updatedAt: 1 }, { expireAfterSeconds: 120 });
export default mongoose.model('ChatRate', schema);
