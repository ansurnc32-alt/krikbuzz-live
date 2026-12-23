import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { scoreDelivery } from '../src/services/scorecard.js';
import { publishBall, subscribe } from '../src/services/liveFeed.js';
import { requireRole } from '../src/middleware/auth.js';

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
