import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { scoreDelivery } from '../src/services/scorecard.js';
import { publishBall, subscribe } from '../src/services/liveFeed.js';
import { requireRole } from '../src/middleware/auth.js';
import { buckets, bucketFor, pointsFor, validatePrediction, isOverLocked } from '../src/services/predictions.js';
import Prediction from '../src/models/Prediction.js';
import { acceptChat, withinChatLimit } from '../src/services/chat.js';
import { generateCommentary } from '../src/services/commentary.js';
import { answerFromMatchData } from '../src/services/askMatch.js';
import { signToken, verifyToken } from '../src/middleware/auth.js';
import { classifyStartupError, validateMongoUri } from '../src/config/startupDiagnostics.js';
import Match from '../src/models/Match.js';
import { getOrGenerateInningsSummary, summarizeInningsFacts } from '../src/services/inningsSummary.js';
import { startSimulator, stopSimulator, simulatorRunning } from '../src/services/simulator.js';

test('scores legal runs and legal balls while wides do not advance the innings', () => {
  const initial = { score: 10, wickets: 1, legalBalls: 5 };
  const legal = scoreDelivery({ runs: 2, extras: 1, extraType: 'bye', wicket: false }, initial);
  assert.deepEqual([legal.score, legal.legalBalls, legal.over, legal.ball], [13, 6, 0, 6]);
  const wide = scoreDelivery({ runs: 0, extras: 1, extraType: 'wide', wicket: true }, initial);
  assert.deepEqual([wide.score, wide.legalBalls, wide.wickets, wide.over, wide.ball], [11, 5, 2, 0, 6]);
});

class FakeSocket extends EventEmitter {
  readyState = 1;
  messages = [];
  send(message) { this.messages.push(JSON.parse(message)); }
  close() { this.readyState = 3; this.emit('close'); }
}

test('replay precedes queued live balls and live fan-out reaches subscribers', async () => {
  const a = new FakeSocket();
  let finishReplay;
  subscribe(a, 'test-replay', () => new Promise((resolve) => { finishReplay = resolve; }));
  await new Promise((resolve) => setImmediate(resolve));
  publishBall({ match: 'test-replay', seq: 2 });
  finishReplay([{ match: 'test-replay', seq: 1 }, { match: 'test-replay', seq: 2 }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(a.messages.map((message) => message.seq), [1, 2]);
  const b = new FakeSocket();
  subscribe(b, 'test-replay', async () => []);
  await new Promise((resolve) => setImmediate(resolve));
  publishBall({ match: 'test-replay', seq: 3 });
  assert.equal(a.messages.at(-1).seq, 3);
  assert.equal(b.messages.at(-1).seq, 3);
  a.close(); b.close();
});

test('Admin role middleware rejects fans and permits admins', () => {
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  const middleware = requireRole('Admin');
  const fanResponse = response();
  middleware({ auth: { role: 'Fan' } }, fanResponse, () => assert.fail('Fan was authorized'));
  assert.equal(fanResponse.statusCode, 403);
  let passed = false;
  middleware({ auth: { role: 'Admin' } }, response(), () => { passed = true; });
  assert.equal(passed, true);
});

test('prediction validation, bucket scoring and one-prediction database constraint', () => {
  assert.equal(validatePrediction({ innings: 1, over: 5, bucket: '6-10' }), true);
  assert.equal(validatePrediction({ innings: 1, over: -1, bucket: '6-10' }), false);
  assert.equal(validatePrediction({ innings: 1, over: 5, bucket: '6' }), false);
  assert.deepEqual([bucketFor(5), bucketFor(6), bucketFor(11)], ['0-5', '6-10', '11+']);
  assert.deepEqual([pointsFor('6-10', '6-10'), pointsFor('0-5', '6-10'), pointsFor('0-5', '11+')], [10, 3, 0]);
  assert.ok(Prediction.schema.indexes().some(([keys, options]) => options.unique && keys.match === 1 && keys.user === 1 && keys.innings === 1 && keys.over === 1));
});

test('prediction locks when the indexed over starts', () => {
  const match = { currentInnings: 1, legalBalls: 0, status: 'scheduled' };
  assert.equal(isOverLocked(match, 1, 0), false);
  assert.equal(isOverLocked({ ...match, legalBalls: 1, status: 'live' }, 1, 0), true);
  assert.equal(isOverLocked({ ...match, legalBalls: 30, status: 'live' }, 1, 5), false);
  assert.equal(isOverLocked({ ...match, legalBalls: 31, status: 'live' }, 1, 5), true);
  assert.equal(isOverLocked(match, 2, 0), true);
});

test('chat sliding-window limiter accepts five and rejects the sixth message', () => {
  const now = 100000;
  assert.equal(withinChatLimit([now - 9000, now - 8000, now - 7000, now - 6000], now), true);
  assert.equal(withinChatLimit([now - 9000, now - 8000, now - 7000, now - 6000, now - 5000], now), false);
  assert.equal(withinChatLimit([now - 11000, now - 10001, now - 9000, now - 8000, now - 7000], now), true);
});

test('chat moderation blocks with 422, fails closed with 503, and persists/broadcasts accepted text', async () => {
  const base = { matchId: 'demo', user: { userId: 'user1', name: 'Fan' }, text: 'hello' };
  await assert.rejects(acceptChat({ ...base, reserveSlot: async () => true, moderator: async () => false }), (error) => error.status === 422);
  await assert.rejects(acceptChat({ ...base, reserveSlot: async () => true, moderator: async () => { throw new Error('offline'); } }), (error) => error.status === 503);
  let saved; let event;
  const message = await acceptChat({ ...base, reserveSlot: async () => true, moderator: async () => true, persist: async (data) => (saved = { ...data, _id: 'msg1' }), broadcast: (_id, item) => { event = item; } });
  assert.equal(saved.name, 'Fan'); assert.equal(message._id, 'msg1'); assert.equal(event.type, 'chat');
  await assert.rejects(acceptChat({ ...base, reserveSlot: async () => false }), (error) => error.status === 429);
});

test('commentary provider failure is contained and cannot block its caller', async () => {
  let persisted = false; let broadcasted = false;
  await assert.doesNotReject(generateCommentary({ _id: 'b1', match: 'demo', seq: 1 }, async () => { throw new Error('provider unavailable'); }, async () => { persisted = true; }, () => { broadcasted = true; }));
  assert.equal(persisted, false); assert.equal(broadcasted, false);
});

test('Ask the Match answers only from supplied stored data and marks unsupported questions unavailable', () => {
  const match = { score: 42, wickets: 2, legalBalls: 36, runRate: 7 };
  const balls = [{ batter: 'Ari', bowler: 'Bo', runs: 4, wicket: false }, { batter: 'Ari', bowler: 'Bo', runs: 1, wicket: true }];
  assert.match(answerFromMatchData('Who is the top scorer?', match, balls), /Ari.*5/);
  assert.match(answerFromMatchData('What is current score?', match, balls), /42\/2/);
  assert.match(answerFromMatchData('What is the weather?', match, balls), /unavailable/);
});

test('Fan/Admin authorization and signed identity validation', () => {
  const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-only-secret';
  const token = signToken({ id: 'u1', role: 'Fan' });
  assert.deepEqual(verifyToken(token), { userId: 'u1', role: 'Fan' });
  const parts = token.split('.'); parts[2] = `${parts[2][0] === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;
  assert.throws(() => verifyToken(parts.join('.')));
  if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  for (const role of ['Fan', 'Admin']) {
    let accepted = false;
    requireRole(role)({ auth: { role } }, { status() { throw Error('unexpected denial'); }, json() {} }, () => { accepted = true; });
    assert.equal(accepted, true);
  }
});

test('startup diagnostics classify safe MongoDB configuration and network errors', () => {
  assert.equal(classifyStartupError(new Error('missing'), 'config'), 'configuration');
  assert.equal(classifyStartupError({ name: 'MongoServerSelectionError', reason: { servers: new Map([['host', { error: { name: 'MongoNetworkError', code: 'ETIMEDOUT' } }]]) } }), 'network timeout');
  assert.equal(classifyStartupError({ name: 'MongoServerError', code: 18 }), 'authentication');
  assert.equal(classifyStartupError({ name: 'MongoNetworkError', cause: { code: 'ENOTFOUND' } }), 'DNS');
  assert.doesNotThrow(() => validateMongoUri('mongodb+srv://user:password@example.mongodb.net/db'));
  assert.throws(() => validateMongoUri('not-a-mongodb-uri'));
});

test('Match schema stores persistent team logos, playingXI rosters and current striker/bowler', () => {
  const doc = new Match({
    _id: 'schema-check',
    teams: [
      { name: 'Harbor Hawks', shortName: 'HH', logoUrl: '/arena/harbor-hawks.png', playingXI: [{ name: 'Ari Cole', role: 'Batter', team: 'Harbor Hawks', isCaptain: true }] },
      { name: 'Valley Vipers', shortName: 'VV', logoUrl: '/arena/valley-vipers.png', playingXI: [{ name: 'Nia Hart', role: 'Bowler', team: 'Valley Vipers', isCaptain: true }] },
    ],
    currentBatter: 'Ari Cole',
    currentBowler: 'Nia Hart',
  });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.teams[0].playingXI[0].name, 'Ari Cole');
  assert.equal(doc.teams[0].playingXI[0].isCaptain, true);
  assert.equal(doc.teams[1].logoUrl, '/arena/valley-vipers.png');
  assert.equal(doc.currentBatter, 'Ari Cole');
  assert.equal(doc.currentBowler, 'Nia Hart');
});

test('innings summary requires at least 3 deliveries and returns insufficient_data without calling provider', async () => {
  let called = false;
  const result = await getOrGenerateInningsSummary({
    matchId: 'demo',
    innings: 1,
    loadMatch: async () => ({ _id: 'demo', currentInnings: 1, teams: [{ name: 'Harbor Hawks' }, { name: 'Valley Vipers' }] }),
    loadBalls: async () => [
      { seq: 1, innings: 1, over: 0, ball: 1, batter: 'A', bowler: 'B', runs: 1, extras: 0, legal: true },
      { seq: 2, innings: 1, over: 0, ball: 2, batter: 'A', bowler: 'B', runs: 4, extras: 0, legal: true },
    ],
    provider: async () => { called = true; return '[]'; },
  });
  assert.equal(called, false);
  assert.equal(result.status, 'insufficient_data');
  assert.deepEqual(result.highlights, []);
});

test('innings summary grounds facts, caches highlights, invalidates on new ball, and handles provider failures', async () => {
  const balls = [
    { seq: 1, innings: 1, over: 0, ball: 1, batter: 'Ari Cole', bowler: 'Nia Hart', runs: 4, extras: 0, legal: true },
    { seq: 2, innings: 1, over: 0, ball: 2, batter: 'Ari Cole', bowler: 'Nia Hart', runs: 6, extras: 0, legal: true },
    { seq: 3, innings: 1, over: 0, ball: 3, batter: 'Ari Cole', bowler: 'Nia Hart', runs: 0, extras: 0, wicket: true, wicketType: 'bowled', dismissedBatter: 'Ari Cole', legal: true },
  ];
  const factsCheck = summarizeInningsFacts({ currentInnings: 1, teams: [{ name: 'Harbor Hawks' }] }, balls, 1);
  assert.equal(factsCheck.facts.score, '10/1');
  assert.equal(factsCheck.facts.topBatter.name, 'Ari Cole');
  assert.equal(factsCheck.facts.topBowler.wickets, 1);

  let providerCalls = 0;
  let savedSummary = null;
  const fresh = await getOrGenerateInningsSummary({
    matchId: 'demo',
    innings: 1,
    loadMatch: async () => ({ _id: 'demo', currentInnings: 1, teams: [{ name: 'Harbor Hawks' }], inningsSummary: savedSummary }),
    loadBalls: async () => balls,
    saveSummary: async (_id, s) => { savedSummary = s; },
    provider: async (prompt) => {
      providerCalls += 1;
      assert.match(prompt, /Ari Cole/);
      assert.match(prompt, /Nia Hart/);
      return JSON.stringify(['Highlight 1', 'Highlight 2', 'Highlight 3']);
    },
  });
  assert.equal(fresh.status, 'ready');
  assert.equal(fresh.cached, false);
  assert.equal(fresh.highlights.length, 3);
  assert.equal(providerCalls, 1);

  const cached = await getOrGenerateInningsSummary({
    matchId: 'demo',
    innings: 1,
    loadMatch: async () => ({ _id: 'demo', currentInnings: 1, teams: [{ name: 'Harbor Hawks' }], inningsSummary: savedSummary }),
    loadBalls: async () => balls,
    provider: async () => { providerCalls += 1; return '[]'; },
  });
  assert.equal(cached.cached, true);
  assert.equal(providerCalls, 1);

  await assert.rejects(
    getOrGenerateInningsSummary({
      matchId: 'demo',
      innings: 1,
      loadMatch: async () => ({ _id: 'demo', currentInnings: 1, teams: [{ name: 'Harbor Hawks' }], inningsSummary: savedSummary }),
      loadBalls: async () => [...balls, { seq: 4, innings: 1, over: 0, ball: 4, batter: 'Mika Ross', bowler: 'Nia Hart', runs: 1, extras: 0, legal: true }],
      provider: async () => { throw new Error('Gemini down'); },
    }),
    (err) => err.status === 503,
  );
});

test('enforces 10-wicket limit, completes innings, and computes partial-over run rate', () => {
  const ninth = { score: 85, wickets: 9, legalBalls: 7, status: 'live' };
  const tenthWicket = scoreDelivery({ runs: 0, extras: 0, wicket: true, legal: true }, ninth);
  assert.equal(tenthWicket.wickets, 10);
  assert.equal(tenthWicket.completed, true);
  assert.equal(tenthWicket.legalBalls, 8);
  assert.equal(tenthWicket.runRate, Number((85 / (8 / 6)).toFixed(2)));

  assert.throws(
    () => scoreDelivery({ runs: 1, extras: 0, wicket: false, legal: true }, { score: 85, wickets: 10, legalBalls: 8, status: 'completed' }),
    (err) => err.status === 409,
  );
  assert.throws(
    () => scoreDelivery({ runs: 4, extras: 0, wicket: false, legal: true }, { score: 85, wickets: 10, legalBalls: 8, status: 'live' }),
    (err) => err.status === 409,
  );
});

test('simulator refuses to start when innings already completed and cleans up loop state', async () => {
  const originalFindById = Match.findById;
  Match.findById = async () => ({ _id: 'done-match', status: 'completed', wickets: 10, teams: [{ name: 'A' }, { name: 'B' }], innings: [] });
  try {
    const started = await startSimulator('done-match');
    assert.equal(started, false);
    assert.equal(simulatorRunning('done-match'), false);
  } finally {
    Match.findById = originalFindById;
    stopSimulator('done-match');
  }
});
