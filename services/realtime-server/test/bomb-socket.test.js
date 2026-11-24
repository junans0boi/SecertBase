import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

const bombKey = f => `bomb:${f.roomCode}:game`;
const seed = (f, startTime, duration = 30_000) => f.redis.set(bombKey(f), JSON.stringify({
  players: ['ALPHA-code', 'BETA-code'], currentPlayer: 'BETA-code', duration, startTime,
  currentQuiz: { category: 'math', question: 'q', answer: '1', alternatives: ['1'] }, passCount: 0, loser: null,
}), 'EX', 300);

test('폭탄: 재시작 뒤 session:restore가 폭발 타이머를 다시 건다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await seed(f, 1_000_000 - 10_000);
  const exploded = [];
  f.clients[0].on('game:bomb:exploded', e => exploded.push(e));
  assert.equal((await f.call(0, 'session:restore', {})).ok, true);
  f.tick(19_999);
  await flush();
  assert.deepEqual(exploded, []);
  f.tick(2);
  await flush();
  assert.equal(exploded.length, 1);
  assert.equal(exploded[0].loser, 'BETA-code');
  assert.equal(await f.redis.get(bombKey(f)), null);
});

test('폭탄: 서버 시작 복구가 폭발 타이머를 다시 건다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  await seed(f, 2_000_000 - 5_000);
  const exploded = [];
  f.clients[1].on('game:bomb:exploded', e => exploded.push(e));
  await f.recover();
  f.tick(25_001);
  await flush();
  assert.equal(exploded.length, 1);
});

test('폭탄: 재대결은 직전 판의 제한 시간을 유지한다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
  const first = await f.call(0, 'game:bomb:new', { duration: 45 });
  assert.equal(first.ok, true);
  f.tick(45_001);
  await flush();
  assert.equal(await f.redis.get(bombKey(f)), null, '폭발 뒤 판 키는 지워진다');
  const started = [];
  f.clients[1].on('game:bomb:started', e => started.push(e));
  assert.equal((await f.call(1, 'game:restart:request', { gameType: 'bomb' })).ok, true);
  assert.equal((await f.call(0, 'game:restart:respond', { accept: true, gameType: 'bomb' })).ok, true);
  await flush();
  assert.equal(started.length, 1);
  assert.equal(started[0].duration, 45);
});
