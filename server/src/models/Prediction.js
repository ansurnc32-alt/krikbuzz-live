import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  match: { type: String, ref: 'Match', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  innings: { type: Number, required: true, min: 1 },
  over: { type: Number, required: true, min: 0 },
  bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
  points: { type: Number, default: 0 },
  scored: { type: Boolean, default: false },
}, { timestamps: true });
schema.index({ match: 1, user: 1, innings: 1, over: 1 }, { unique: true });
schema.index({ match: 1, innings: 1, over: 1 });
export default mongoose.model('Prediction', schema);
