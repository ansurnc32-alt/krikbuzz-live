import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import { reserveBallSequence } from '../models/Ball.js';
import { scoreDelivery } from './scorecard.js';
import { publishBall } from './liveFeed.js';
import { generateCommentary } from './commentary.js';
import { settleCompletedOver } from './predictions.js';
import { getOrGenerateInningsSummary } from './inningsSummary.js';

const queues = new Map();

async function persistDelivery(matchId, input) {
  const match = await Match.findById(matchId);
  if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });
  const scored = scoreDelivery(input, match);
  const seq = await reserveBallSequence(matchId);
  const ball = await Ball.create({
    ...input,
    match: matchId,
    seq,
    legal: scored.legal,
    over: scored.over,
    ball: scored.ball,
    timestamp: new Date(),
  });
  await Match.updateOne({ _id: matchId }, {
    $set: {
      score: scored.score,
      wickets: scored.wickets,
      legalBalls: scored.legalBalls,
      runRate: scored.runRate,
      status: scored.completed ? 'completed' : 'live',
      currentBatter: input.batter || '',
      currentBowler: input.bowler || '',
    },
    $inc: { [`innings.${Math.max((match.currentInnings ?? 1) - 1, 0)}.runs`]: scored.totalRuns, [`innings.${Math.max((match.currentInnings ?? 1) - 1, 0)}.legalBalls`]: Number(scored.legal), [`innings.${Math.max((match.currentInnings ?? 1) - 1, 0)}.wickets`]: Number(Boolean(input.wicket)) },
  });
  const result = ball.toObject();
  publishBall(result);
  void generateCommentary(result).catch(() => {});
  if (scored.legal && scored.legalBalls % 6 === 0) {
    void settleCompletedOver(matchId, input.innings, scored.over).catch((error) => console.error(`Prediction scoring failed: ${error.message}`));
    void getOrGenerateInningsSummary({ matchId, innings: input.innings }).catch(() => {});
  }
  return result;
}

export function processDelivery(matchId, delivery) {
  const previous = queues.get(matchId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => persistDelivery(matchId, delivery));
  queues.set(matchId, current);
  return current.finally(() => { if (queues.get(matchId) === current) queues.delete(matchId); });
}
