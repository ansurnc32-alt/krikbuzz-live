import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import Prediction from '../models/Prediction.js';
import { processDelivery } from './delivery.js';

const loops = new Map();
const players = [['Ari Cole', 'Mika Ross', 'Finn Vale'], ['Nia Hart', 'Owen Pike', 'Jules Reed']];

function randomDelivery(match) {
  const extraType = Math.random() < 0.10 ? (Math.random() < 0.5 ? 'wide' : 'no-ball') : null;
  const legal = !extraType;
  const runs = [0, 0, 1, 1, 2, 3, 4, 6][Math.floor(Math.random() * 8)];
  const wicket = !extraType && Math.random() < 0.07;
  return {
    innings: match.currentInnings ?? 1,
    batter: players[0][Math.floor(Math.random() * players[0].length)],
    bowler: players[1][Math.floor(Math.random() * players[1].length)],
    runs: extraType === 'wide' ? 0 : runs,
    extras: extraType ? 1 : 0,
    extraType,
    wicket,
    wicketType: wicket ? 'bowled' : null,
    dismissedBatter: wicket ? players[0][0] : null,
    legal,
  };
}

export async function startSimulator(matchId = 'demo') {
  if (loops.has(matchId)) return false;
  const state = { stopped: false, timer: null };
  loops.set(matchId, state);
  try {
    let match = await Match.findById(matchId);
    if (!match && matchId === 'demo') {
      match = await Match.findOneAndUpdate({ _id: 'demo' }, { $setOnInsert: {
        teams: [{ name: 'Harbor Hawks', shortName: 'HH' }, { name: 'Valley Vipers', shortName: 'VV' }], status: 'scheduled',
      } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    }
    if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });
    if (match.status === 'completed' || (match.wickets ?? 0) >= 10) {
      stopSimulator(matchId);
      return false;
    }
    if (!match.innings.length) {
      match.innings = [{ number: 1, battingTeam: match.teams[0].name, runs: 0, wickets: 0, legalBalls: 0 }];
      match.currentInnings = 1;
      await match.save();
    }
    if (state.stopped) return false;
    const tick = async () => {
      if (state.stopped) return;
      try {
        const current = await Match.findById(matchId);
        if (!current || current.status === 'completed' || (current.wickets ?? 0) >= 10) {
          stopSimulator(matchId);
          return;
        }
        const saved = await processDelivery(matchId, randomDelivery(current));
        if (saved?.wicket && (current.wickets ?? 0) + 1 >= 10) {
          stopSimulator(matchId);
          return;
        }
      } catch (error) {
        if (error?.status === 409) {
          stopSimulator(matchId);
          return;
        }
        console.error(`Simulator delivery failed for ${matchId}: ${error.message}`);
      }
      if (!state.stopped) state.timer = setTimeout(tick, 3000);
    };
    void tick();
    return true;
  } catch (error) {
    stopSimulator(matchId);
    throw error;
  }
}

export function simulatorRunning(matchId) { return loops.has(matchId); }

export function stopSimulator(matchId = 'demo') {
  const state = loops.get(matchId);
  if (!state) return false;
  state.stopped = true;
  clearTimeout(state.timer);
  loops.delete(matchId);
  return true;
}

export async function resetMatch(matchId = 'demo') {
  stopSimulator(matchId);
  const match = await Match.findById(matchId);
  if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });
  await Promise.all([
    Ball.deleteMany({ match: matchId }),
    Prediction.deleteMany({ match: matchId }),
  ]);
  const batter = match.teams?.[0]?.playingXI?.[0]?.name || '';
  const bowler = match.teams?.[1]?.playingXI?.[0]?.name || '';
  await Match.updateOne(
    { _id: matchId },
    {
      $set: {
        status: 'scheduled',
        score: 0,
        wickets: 0,
        legalBalls: 0,
        runRate: 0,
        lastBallSeq: 0,
        innings: [],
        currentInnings: 1,
        currentBatter: batter,
        currentBowler: bowler,
      },
      $unset: { inningsSummary: 1 },
    },
  );
  return true;
}
