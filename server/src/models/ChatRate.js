import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  timestamps: { type: [Date], default: [] },
  allowed: { type: Boolean, default: true },
}, { versionKey: false, timestamps: true });
schema.index({ updatedAt: 1 }, { expireAfterSeconds: 120 });
export default mongoose.model('ChatRate', schema);
