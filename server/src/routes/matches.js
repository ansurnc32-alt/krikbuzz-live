import { Router } from 'express';
import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { startSimulator, simulatorRunning } from '../services/simulator.js';
import Prediction from '../models/Prediction.js';
import User from '../models/User.js';
import { buckets, leaderboardFor } from '../services/predictions.js';
import { acceptChat } from '../services/chat.js';
import Ball from '../models/Ball.js';

const router = Router();
const asyncRoute = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
router.get('/', asyncRoute(async (_request, response) => response.json({ matches: await Match.find().sort({ updatedAt: -1 }).lean() })));
router.get('/:id/balls', asyncRoute(async (request, response) => {
  const since = request.query.since === undefined ? 0 : Number(request.query.since);
  if (!request.params.id || !Number.isSafeInteger(since) || since < 0) return response.status(400).json({ error: 'Invalid match ID or since sequence' });
  const match = await Match.exists({ _id: request.params.id });
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const balls = await Ball.find({ match: request.params.id, seq: { $gt: since } }).sort({ seq: 1 }).lean();
  return response.json({ balls });
}));
router.post('/:id/simulate', authenticate, requireRole('Admin'), asyncRoute(async (request, response) => {
  const started = await startSimulator(request.params.id);
  return response.status(started ? 202 : 200).json({ status: simulatorRunning(request.params.id) ? 'running' : 'stopped' });
}));
router.post('/:id/predictions', authenticate, requireRole('Fan'), asyncRoute(async (request, response) => {
  const { innings, over, bucket } = request.body ?? {};
  if (!Number.isInteger(innings) || innings < 1 || !Number.isInteger(over) || over < 0 || !buckets.includes(bucket)) return response.status(400).json({ error: 'Invalid prediction' });
  const match = await Match.findById(request.params.id).lean();
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const currentInnings = match.currentInnings ?? 1;
  if (innings !== currentInnings || Math.floor((match.legalBalls ?? 0) / 6) >= over || (match.status !== 'scheduled' && match.status !== 'live')) return response.status(409).json({ error: 'Predictions for this over are locked' });
  try {
    const prediction = await Prediction.create({ match: request.params.id, user: request.auth.userId, innings, over, bucket });
    return response.status(201).json({ prediction: { innings, over, bucket, points: prediction.points } });
  } catch (error) {
    if (error.code === 11000) return response.status(409).json({ error: 'Prediction already submitted for this over' });
    throw error;
  }
}));
router.get('/:id/leaderboard', asyncRoute(async (request, response) => response.json({ leaderboard: await leaderboardFor(request.params.id) })));
router.post('/:id/chat', authenticate, requireRole('Fan'), asyncRoute(async (request, response) => {
  const text = request.body?.text;
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 300 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) return response.status(400).json({ error: 'Chat text must be 1–300 characters' });
  const user = await User.findById(request.auth.userId).select('name').lean();
  if (!user) return response.status(401).json({ error: 'Authentication required' });
  const match = await Match.exists({ _id: request.params.id });
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const message = await acceptChat({ matchId: request.params.id, user: { ...request.auth, name: user.name }, text: text.trim() });
  return response.status(201).json({ message });
}));
router.post('/:id/ask', asyncRoute(async (request, response) => {
  const question = request.body?.question;
  if (typeof question !== 'string' || !question.trim() || question.length > 300) return response.status(400).json({ error: 'Question must be 1–300 characters' });
  const match = await Match.findById(request.params.id).lean();
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const balls = await Ball.find({ match: request.params.id }).sort({ seq: 1 }).select('innings batter bowler runs extras wicket').lean();
  let answer = 'That information is unavailable from the stored match data.';
  const q = question.toLowerCase();
  if (/top scorer|most runs|leading batter/.test(q)) {
    const totals = new Map();
    for (const ball of balls) totals.set(ball.batter, (totals.get(ball.batter) ?? 0) + ball.runs);
    const leader = [...totals].sort((a, b) => b[1] - a[1])[0];
    if (leader) answer = `${leader[0]} is the top scorer with ${leader[1]} batter runs.`;
  } else if (/leading wicket.?taker|most wickets|top bowler/.test(q)) {
    const totals = new Map();
    for (const ball of balls) if (ball.wicket) totals.set(ball.bowler, (totals.get(ball.bowler) ?? 0) + 1);
    const leader = [...totals].sort((a, b) => b[1] - a[1])[0];
    if (leader) answer = `${leader[0]} leads the wicket-takers with ${leader[1]} wickets.`;
  } else if (/wicket/.test(q)) answer = `The current score is ${match.score}/${match.wickets}.`;
  else if (/score|run rate|runs/.test(q)) answer = `The current score is ${match.score}/${match.wickets} after ${match.legalBalls} legal balls (run rate ${match.runRate}).`;
  return response.json({ answer });
}));

export default router;
