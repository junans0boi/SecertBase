// 재시작 직후 stale 판 삭제 방지(서버 안정화 6): 서버가 막 떠서 뷰어가 0명이어도 진행 중인 판을
// 정산·기권 처리 없이 지우지 않는다. 시작 복구가 유예를 걸고, 잠수 기권(90초)이 유예(150초)보다 먼저 온다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarbleGameState, fixture, flush } from './support/socket-harness.js';

const A = 'ALPHA-code';
const B = 'BETA-code';
const key = f => `marble:${f.roomCode}:game`;

async function runningGame(f) {
  const state = createMarbleGameState(A, B);
  state.phase = 'throwing';
  state.currentTurn = A;
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
}

test('right after a restart the first player joining the lobby resumes the game instead of deleting it', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await runningGame(f);
  await f.recover();
  const joined = await f.call(1, 'game:lobby:join', { gameType: 'marble' });
  assert.equal(joined.status, 'resumed');
  assert.ok(await f.redis.get(key(f)), 'state must survive');
});

test('without a restart recovery an unviewed leftover state is still treated as stale', async t => {
  const f = await fixture(t);
  await runningGame(f);
  const joined = await f.call(1, 'game:lobby:join', { gameType: 'marble' });
  assert.notEqual(joined.status, 'resumed');
  assert.equal(await f.redis.get(key(f)), null);
});

test('nobody returns: AFK settles the game as a forfeit before the cleanup grace deletes the state', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  await runningGame(f);
  const events = [];
  f.clients[1].on('game:afk:forfeit', e => events.push(['forfeit', e.loser]));
  f.clients[1].on('game:marble:ended', e => events.push(['ended', e.winReason]));
  await f.recover();
  f.tick(90_001);
  await flush();
  assert.deepEqual(events, [['ended', 'forfeit'], ['forfeit', A]]); // 서버 상태 확정(ended) 뒤에 기권 안내가 나간다
  assert.equal(f.results.length, 1, 'the forfeit is recorded before any cleanup');
});

test('the post-restart grace deletes a state that nobody ever came back to', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
  await runningGame(f);
  // 잠수 기권이 걸리지 않는 판(기다리는 사람이 없음)을 흉내 낸다.
  const state = JSON.parse(await f.redis.get(key(f)));
  state.currentTurn = null;
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
  await f.recover();
  f.tick(150_001);
  await flush();
  assert.equal(await f.redis.get(key(f)), null);
});

test('entering the game view after a restart cancels the cleanup', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 });
  await runningGame(f);
  const state = JSON.parse(await f.redis.get(key(f)));
  state.currentTurn = null;
  await f.redis.set(key(f), JSON.stringify(state), 'EX', 7200);
  await f.recover();
  assert.equal((await f.call(0, 'game:session:enter', { gameType: 'marble' })).ok, true);
  f.tick(150_001);
  await flush();
  assert.ok(await f.redis.get(key(f)));
});
