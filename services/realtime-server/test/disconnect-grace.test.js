// disconnect 유예(서버 안정화 4·5): 가위바위보 판과 로비를 끊김 즉시 지우지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

const rpsKey = f => `rps:${f.roomCode}:game`;
const lobbyKey = (f, gameType) => `lobby:${f.roomCode}:${gameType}`;
const GRACE = 150_000;

async function startRps(f) {
  assert.equal((await f.call(1, 'game:rps:start', { mode: 'single' })).ok, true);
  assert.ok(await f.redis.get(rpsKey(f)));
}

test('rps: a dropped socket does not delete the game immediately and the opponent is not told it was cancelled', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await startRps(f);
  const cancelled = [];
  f.clients[1].on('game:rps:cancelled', e => cancelled.push(e));
  f.clients[0].disconnect();
  await flush();
  assert.ok(await f.redis.get(rpsKey(f)), 'the game survives the grace period');
  assert.deepEqual(cancelled, []);
});

test('rps: the user coming back within the grace period keeps the game', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  await startRps(f);
  f.clients[0].disconnect();
  await flush();
  await f.reconnect(0);
  f.tick(GRACE + 1);
  await flush();
  assert.ok(await f.redis.get(rpsKey(f)), 'reconnected user keeps the game');
});

test('rps: still gone after the grace period → the game is cancelled with player_disconnected', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
  await startRps(f);
  const cancelled = [];
  f.clients[1].on('game:rps:cancelled', e => cancelled.push(e));
  f.clients[0].disconnect();
  await flush();
  f.tick(GRACE + 1);
  await flush();
  assert.equal(await f.redis.get(rpsKey(f)), null);
  assert.deepEqual(cancelled, [{ reason: 'player_disconnected', by: 'ALPHA-code' }]);
});

test('rps: a finished game is left alone after the grace period', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 });
  await startRps(f);
  const game = JSON.parse(await f.redis.get(rpsKey(f)));
  game.gameWinner = 'ALPHA-code';
  await f.redis.set(rpsKey(f), JSON.stringify(game));
  f.clients[0].disconnect();
  await flush();
  f.tick(GRACE + 1);
  await flush();
  assert.ok(await f.redis.get(rpsKey(f)));
});
