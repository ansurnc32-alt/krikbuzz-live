import { Router } from 'express';
import Match from '../models/Match.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { startSimulator, stopSimulator, simulatorRunning, resetMatch } from '../services/simulator.js';
import Prediction from '../models/Prediction.js';
import User from '../models/User.js';
import { validatePrediction, isOverLocked, leaderboardFor } from '../services/predictions.js';
import { acceptChat } from '../services/chat.js';
import Ball from '../models/Ball.js';
import { answerFromMatchData } from '../services/askMatch.js';
import { getOrGenerateInningsSummary } from '../services/inningsSummary.js';

const router = Router();
const asyncRoute = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
const simStatusFor = (match) => (simulatorRunning(match._id) ? 'running' : (match.status === 'completed' || (match.wickets ?? 0) >= 10) ? 'completed' : 'stopped');

router.get('/', asyncRoute(async (_request, response) => {
  const matches = await Match.find().sort({ updatedAt: -1 }).lean();
  return response.json({ matches: matches.map((m) => ({ ...m, simulatorStatus: simStatusFor(m) })) });
}));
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
  if (started) return response.status(202).json({ status: 'running' });
  if (simulatorRunning(request.params.id)) return response.json({ status: 'running' });
  const match = await Match.findById(request.params.id).select('status wickets').lean();
  const completed = match && (match.status === 'completed' || (match.wickets ?? 0) >= 10);
  return response.json({
    status: completed ? 'completed' : 'stopped',
    reason: completed ? 'Innings already completed (10 wickets fallen).' : 'Simulator is stopped.',
  });
}));
router.post('/:id/simulate/stop', authenticate, requireRole('Admin'), (request, response) => {
  const stopped = stopSimulator(request.params.id);
  return response.json({
    status: simulatorRunning(request.params.id) ? 'running' : 'stopped',
    stopped,
    reason: stopped ? 'Simulator stopped manually.' : 'Simulator was not running.',
  });
});
router.post('/:id/reset', authenticate, requireRole('Admin'), asyncRoute(async (request, response) => {
  await resetMatch(request.params.id);
  return response.json({ status: 'stopped', reason: 'Match reset to 0/0 (scheduled). Ready to start simulator.' });
}));
router.post('/:id/predictions', authenticate, requireRole('Fan'), asyncRoute(async (request, response) => {
  const { innings, over, bucket } = request.body ?? {};
  if (!validatePrediction({ innings, over, bucket })) return response.status(400).json({ error: 'Invalid prediction' });
  const match = await Match.findById(request.params.id).lean();
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const currentInnings = match.currentInnings ?? 1;
  const overHasStarted = await Ball.exists({ match: request.params.id, innings, over });
  if (overHasStarted || isOverLocked(match, innings, over)) return response.status(409).json({ error: 'Predictions for this over are locked' });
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
router.get('/:id/summary', authenticate, asyncRoute(async (request, response) => {
  const innings = request.query.innings === undefined ? undefined : Number(request.query.innings);
  if (innings !== undefined && (!Number.isSafeInteger(innings) || innings < 1)) return response.status(400).json({ error: 'Invalid innings parameter' });
  const summary = await getOrGenerateInningsSummary({ matchId: request.params.id, innings });
  return response.json(summary);
}));
router.post('/:id/ask', asyncRoute(async (request, response) => {
  const question = request.body?.question;
  if (typeof question !== 'string' || !question.trim() || question.length > 300) return response.status(400).json({ error: 'Question must be 1–300 characters' });
  const match = await Match.findById(request.params.id).lean();
  if (!match) return response.status(404).json({ error: 'Match not found' });
  const balls = await Ball.find({ match: request.params.id }).sort({ seq: 1 }).select('innings batter bowler runs extras wicket').lean();
  return response.json({ answer: answerFromMatchData(question, match, balls) });
}));

export default router;
