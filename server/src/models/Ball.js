import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema({
  match: { type: String, ref: 'Match', required: true },
  innings: { type: Number, required: true, min: 1 },
  over: { type: Number, required: true, min: 0 },
  ball: { type: Number, required: true, min: 1 },
  seq: { type: Number, required: true, min: 1, validate: Number.isInteger },
  batter: { type: String, required: true, trim: true },
  bowler: { type: String, required: true, trim: true },
  runs: { type: Number, default: 0, min: 0 },
  extras: { type: Number, default: 0, min: 0 },
  extraType: { type: String, enum: ['wide', 'no-ball', 'bye', 'leg-bye', 'penalty', null], default: null },
  wicket: { type: Boolean, default: false },
  wicketType: { type: String, default: null },
  dismissedBatter: { type: String, default: null },
  legal: { type: Boolean, required: true },
  timestamp: { type: Date, default: Date.now, required: true },
  commentary: { type: String, default: null },
}, { versionKey: false });

ballSchema.index({ match: 1, seq: 1 }, { unique: true });
ballSchema.index({ match: 1, innings: 1, over: 1, ball: 1 });

export async function reserveBallSequence(matchId) {
  const Match = mongoose.model('Match');
  const match = await Match.findByIdAndUpdate(matchId, { $inc: { lastBallSeq: 1 } }, { new: true, projection: { lastBallSeq: 1 } });
  if (!match) throw new Error('Match not found');
  return match.lastBallSeq;
}

export default mongoose.model('Ball', ballSchema);
