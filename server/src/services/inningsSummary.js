import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import { askGemini } from './ai.js';

export function summarizeInningsFacts(match, balls, innings = match?.currentInnings || 1) {
  const inningsBalls = balls
    .filter((b) => Number(b.innings || 1) === Number(innings))
    .sort((a, b) => a.seq - b.seq);

  if (inningsBalls.length < 3) {
    return {
      sufficient: false,
      innings,
      ballCount: inningsBalls.length,
      lastBallSeq: inningsBalls.at(-1)?.seq || 0,
      facts: null,
    };
  }

  const batters = new Map();
  const bowlers = new Map();
  const overs = new Map();
  const wickets = [];
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;

  for (const ball of inningsBalls) {
    const r = Number(ball.runs) || 0;
    const ex = Number(ball.extras) || 0;
    const ballRuns = r + ex;
    totalRuns += ballRuns;
    if (ball.legal) legalBalls += 1;
    if (r === 4) fours += 1;
    if (r === 6) sixes += 1;

    const bat = batters.get(ball.batter) || { name: ball.batter, runs: 0, fours: 0, sixes: 0 };
    bat.runs += r;
    if (r === 4) bat.fours += 1;
    if (r === 6) bat.sixes += 1;
    batters.set(ball.batter, bat);

    const byes = ['bye', 'leg-bye'].includes(ball.extraType);
    const bowl = bowlers.get(ball.bowler) || { name: ball.bowler, wickets: 0, conceded: 0, legalBalls: 0 };
    bowl.legalBalls += Number(Boolean(ball.legal));
    bowl.conceded += r + (byes ? 0 : ex);
    if (ball.wicket && !['run out', 'retired hurt', 'obstructing the field'].includes(String(ball.wicketType).toLowerCase())) {
      bowl.wickets += 1;
    }
    bowlers.set(ball.bowler, bowl);

    const overKey = Number(ball.over) || 0;
    const ov = overs.get(overKey) || { over: overKey + 1, runs: 0, wickets: 0 };
    ov.runs += ballRuns;
    if (ball.wicket) ov.wickets += 1;
    overs.set(overKey, ov);

    if (ball.wicket) {
      totalWickets += 1;
      wickets.push({
        delivery: `${ball.over}.${ball.ball}`,
        batter: ball.dismissedBatter || ball.batter,
        bowler: ball.bowler,
        wicketType: ball.wicketType || 'wicket',
      });
    }
  }

  const topBatter = [...batters.values()].sort((a, b) => b.runs - a.runs)[0] || null;
  const topBowler = [...bowlers.values()].sort((a, b) => b.wickets - a.wickets || a.conceded - b.conceded)[0] || null;
  const peakOver = [...overs.values()].sort((a, b) => b.runs - a.runs)[0] || null;
  const inningsInfo = match?.innings?.find((item) => item.number === innings);

  return {
    sufficient: true,
    innings,
    ballCount: inningsBalls.length,
    lastBallSeq: inningsBalls.at(-1).seq,
    facts: {
      innings,
      battingTeam: inningsInfo?.battingTeam || match?.teams?.[0]?.name || 'Batting side',
      score: `${totalRuns}/${totalWickets}`,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls ? Number((totalRuns / (legalBalls / 6)).toFixed(2)) : 0,
      boundaries: { fours, sixes },
      topBatter,
      topBowler,
      peakOver,
      keyWickets: wickets.slice(0, 3),
    },
  };
}

export function parseThreeHighlights(rawText) {
  const text = String(rawText || '').trim();
  if (!text) throw new Error('Empty summary response');

  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed)) {
        const clean = parsed.map((item) => String(item || '').trim()).filter(Boolean);
        if (clean.length === 3) return clean;
      }
    } catch {}
  }

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  if (lines.length >= 3) return lines.slice(0, 3);
  throw new Error('Summary must contain 3 highlights');
}

export async function getOrGenerateInningsSummary({
  matchId,
  innings,
  loadMatch = (id) => Match.findById(id).lean(),
  loadBalls = (id, inn) => Ball.find({ match: id, innings: inn }).sort({ seq: 1 }).lean(),
  saveSummary = (id, summary) => Match.updateOne({ _id: id }, { $set: { inningsSummary: summary } }),
  provider = askGemini,
} = {}) {
  const match = await loadMatch(matchId);
  if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });

  const targetInnings = Number.isSafeInteger(innings) && innings >= 1 ? innings : (match.currentInnings || 1);
  const balls = await loadBalls(matchId, targetInnings);
  const summaryInput = summarizeInningsFacts(match, balls, targetInnings);

  if (!summaryInput.sufficient) {
    return {
      status: 'insufficient_data',
      innings: targetInnings,
      highlights: [],
      message: 'At least 3 persisted deliveries are required to generate an innings summary.',
    };
  }

  const cached = match.inningsSummary;
  if (
    cached &&
    Number(cached.innings) === targetInnings &&
    Number(cached.ballCount) === summaryInput.ballCount &&
    Number(cached.lastBallSeq) === summaryInput.lastBallSeq &&
    Array.isArray(cached.highlights) &&
    cached.highlights.length === 3
  ) {
    return {
      status: 'ready',
      innings: targetInnings,
      cached: true,
      generatedAt: cached.generatedAt,
      highlights: cached.highlights,
    };
  }

  let highlights;
  try {
    const prompt = [
      'Generate an innings summary with EXACTLY 3 concise cricket broadcast highlights.',
      'Use ONLY the verified match facts below (covering batting, bowling, momentum, and wickets when present).',
      'Never invent any player name, score, wicket, or event not in the facts.',
      'Return ONLY a JSON array of 3 strings.',
      `Facts: ${JSON.stringify(summaryInput.facts)}`,
    ].join('\n');
    const raw = await provider(prompt, { timeoutMs: 7000 });
    highlights = parseThreeHighlights(raw);
  } catch {
    throw Object.assign(new Error('AI innings summary is temporarily unavailable'), { status: 503 });
  }

  const generatedAt = new Date();
  await saveSummary(matchId, {
    innings: targetInnings,
    ballCount: summaryInput.ballCount,
    lastBallSeq: summaryInput.lastBallSeq,
    highlights,
    generatedAt,
  });

  return {
    status: 'ready',
    innings: targetInnings,
    cached: false,
    generatedAt,
    highlights,
  };
}
