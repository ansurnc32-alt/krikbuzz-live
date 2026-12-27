import Match from '../models/Match.js';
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
    runs: extraType === 'no-ball' ? runs : runs,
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
  let match = await Match.findById(matchId);
  if (!match && matchId === 'demo') {
    match = await Match.findOneAndUpdate({ _id: 'demo' }, { $setOnInsert: {
      teams: [{ name: 'India', shortName: 'IND' }, { name: 'Australia', shortName: 'AUS' }], status: 'scheduled',
    } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  }
  if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });
  if (!match.innings.length) {
    match.innings = [{ number: 1, battingTeam: match.teams[0].name, runs: 0, wickets: 0, legalBalls: 0 }];
    match.currentInnings = 1;
    await match.save();
  }
  const state = { stopped: false };
  loops.set(matchId, state);
  const tick = async () => {
    if (state.stopped) return;
    try {
      const current = await Match.findById(matchId);
      if (current) await processDelivery(matchId, randomDelivery(current));
    } catch (error) {
      console.error(`Simulator delivery failed for ${matchId}: ${error.message}`);
    }
    if (!state.stopped) state.timer = setTimeout(tick, 3000);
  };
  void tick();
  return true;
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
