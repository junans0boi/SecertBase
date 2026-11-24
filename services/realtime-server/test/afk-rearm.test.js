// AFK 재무장(서버 안정화 3): 서버 재시작 뒤에도 session:restore / game:session:enter / 시작 복구가
// 잠수 감시를 다시 건다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarbleGameState, fixture, flush } from './support/socket-harness.js';

const A = 'ALPHA-code';
const B = 'BETA-code';
const key = f => `marble:${f.roomCode}:game`;

async function throwingGame(f) {
  const state = createMarbleGameState(A, B);
  state.phase = 'throwing';
  state.currentTurn = A;
  state.startRolls = { [A]: 6, [B]: 1 };
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
  return state;
}

function watch(f) {
  const forfeits = [];
  f.clients[1].on('game:afk:forfeit', e => forfeits.push(e));
  return forfeits;
}

test('server start recovery arms AFK for games already in progress', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await throwingGame(f);
  const forfeits = watch(f);
  await f.recover();
  f.tick(90_001);
  await flush();
  assert.deepEqual(forfeits.map(e => [e.gameType, e.loser, e.winner]), [['marble', A, B]]);
  assert.equal(await f.redis.get(key(f)), null);
});

test('session:restore arms AFK for the restored game', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  await throwingGame(f);
  const forfeits = watch(f);
  assert.equal((await f.call(0, 'session:restore', {})).ok, true);
  f.tick(90_001);
  await flush();
  assert.equal(forfeits.length, 1);
});

test('game:session:enter arms AFK for a resumable game', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
  await throwingGame(f);
  const forfeits = watch(f);
  assert.equal((await f.call(0, 'game:session:enter', { gameType: 'marble' })).ok, true);
  f.tick(90_001);
  await flush();
  assert.equal(forfeits.length, 1);
});

test('restoring again does not restart the clock of an already armed game', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 });
  await throwingGame(f);
  const forfeits = watch(f);
  await f.call(0, 'session:restore', {});
  f.tick(60_000);
  await f.call(1, 'session:restore', {});
  f.tick(30_001);
  await flush();
  assert.equal(forfeits.length, 1, 'refresh keeps the original deadline for an unchanged state');
});

test('a marble game in order_countdown is watched too (waitingOn is not null)', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 5_000_000 });
  const state = await throwingGame(f);
  state.phase = 'order_countdown';
  state.orderCountdownUntil = 5_000_000 + 3_000;
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
  await f.recover();
  const forfeits = watch(f);
  // 카운트다운이 끝나 상태가 바뀌면 90초 시점에 다시 세기 시작하고, 그 뒤에도 잠수면 기권이다.
  f.tick(3_001);
  await flush();
  f.tick(87_000);
  await flush();
  assert.equal(forfeits.length, 0);
  f.tick(90_001);
  await flush();
  assert.equal(forfeits.length, 1);
});
