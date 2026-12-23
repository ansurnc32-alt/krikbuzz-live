import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  shortName: { type: String, required: true, trim: true, maxlength: 5 },
}, { _id: false });

const inningsSchema = new mongoose.Schema({
  number: { type: Number, required: true, min: 1 },
  battingTeam: { type: String, required: true },
  runs: { type: Number, default: 0, min: 0 },
  wickets: { type: Number, default: 0, min: 0, max: 10 },
  legalBalls: { type: Number, default: 0, min: 0 },
}, { _id: false });

const matchSchema = new mongoose.Schema({
  _id: { type: String, default: () => new mongoose.Types.ObjectId().toString() },
  teams: { type: [teamSchema], required: true, validate: (teams) => teams.length === 2 },
  innings: { type: [inningsSchema], default: [] },
  currentInnings: { type: Number, min: 1 },
  status: { type: String, enum: ['scheduled', 'live', 'completed'], default: 'scheduled' },
  score: { type: Number, default: 0, min: 0 },
  wickets: { type: Number, default: 0, min: 0, max: 10 },
  legalBalls: { type: Number, default: 0, min: 0 },
  runRate: { type: Number, default: 0, min: 0 },
  lastBallSeq: { type: Number, default: 0, min: 0 },
}, { timestamps: true, versionKey: false });

export default mongoose.model('Match', matchSchema);
