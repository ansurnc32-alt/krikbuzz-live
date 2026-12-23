import Prediction from '../models/Prediction.js';
import Ball from '../models/Ball.js';

export const buckets = ['0-5', '6-10', '11+'];
export function bucketFor(runs) { return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+'; }
export function pointsFor(predicted, actual) {
  const distance = Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

export async function settleCompletedOver(matchId, innings, over) {
  const deliveries = await Ball.find({ match: matchId, innings, over }).lean();
  if (deliveries.filter((ball) => ball.legal).length < 6) return false;
  const actual = bucketFor(deliveries.reduce((sum, ball) => sum + ball.runs + ball.extras, 0));
  const predictions = await Prediction.find({ match: matchId, innings, over, scored: false }).select('_id bucket');
  for (const prediction of predictions) {
    await Prediction.updateOne({ _id: prediction._id, scored: false }, { $set: { points: pointsFor(prediction.bucket, actual), scored: true } });
  }
  return true;
}

export async function leaderboardFor(matchId) {
  return Prediction.aggregate([
    { $match: { match: matchId } },
    { $group: { _id: '$user', points: { $sum: '$points' } } },
    { $sort: { points: -1, _id: 1 } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
    { $project: { _id: 0, userId: '$_id', name: '$user.name', points: 1 } },
  ]).then((rows) => rows.map((row, index) => ({ rank: index + 1, name: row.name, points: row.points })));
}
