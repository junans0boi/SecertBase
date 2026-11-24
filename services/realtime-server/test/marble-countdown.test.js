// 마블 선공 카운트다운(서버 안정화 2): 전역 setTimeout이 아니라 orderCountdownUntil 기준 서버 타이머이고,
// 재시작 뒤에도 session:restore / 서버 시작 복구가 다시 건다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarbleGameState, fixture, flush } from './support/socket-harness.js';

const A = 'ALPHA-code';
const B = 'BETA-code';
const key = f => `marble:${f.roomCode}:game`;
const read = async f => JSON.parse(await f.redis.get(key(f)));

async function countdownGame(f, until) {
  const state = createMarbleGameState(A, B);
  state.phase = 'order_countdown';
  state.currentTurn = A;
  state.startRolls = { [A]: 6, [B]: 1 };
  state.orderCountdownUntil = until;
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
  return state;
}

test('both start rolls schedule the countdown on the server timer and it ends in throwing', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await f.call(0, 'game:marble:new', {});
  let state;
  for (let i = 0; i < 20; i++) {
    await f.call(0, 'game:marble:roll_start', {});
    await f.call(1, 'game:marble:roll_start', {});
    state = await read(f);
    if (state.phase === 'order_countdown') break;
  }
  assert.equal(state.phase, 'order_countdown');
  f.tick(3_001);
  await flush();
  const after = await read(f);
  assert.equal(after.phase, 'throwing');
  assert.equal(after.orderCountdownUntil, null);
});

test('after a restart, server start recovery re-arms a pending countdown', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  await countdownGame(f, 2_003_000);
  await f.recover();
  f.tick(3_001);
  await flush();
  assert.equal((await read(f)).phase, 'throwing');
});

test('an already expired countdown is finished immediately on recovery', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
  await countdownGame(f, 2_990_000);
  await f.recover();
  f.tick(1);
  await flush();
  assert.equal((await read(f)).phase, 'throwing');
});

test('session:restore re-arms the countdown when no timer exists', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 });
  await countdownGame(f, 4_002_000);
  const restored = await f.call(0, 'session:restore', {});
  assert.equal(restored.activeGames.marble.phase, 'order_countdown');
  f.tick(2_001);
  await flush();
  assert.equal((await read(f)).phase, 'throwing');
});

test('restoring twice does not stack timers or re-run the transition', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 5_000_000 });
  await countdownGame(f, 5_002_000);
  const states = [];
  f.clients[1].on('game:marble:state', s => states.push(s));
  await f.call(0, 'session:restore', {});
  await f.call(1, 'session:restore', {});
  await f.recover();
  f.tick(2_001);
  await flush();
  assert.equal(states.filter(s => s.phase === 'throwing').length, 1);
});
