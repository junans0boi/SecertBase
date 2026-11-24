/**
 * game-reconnect.test.js
 *
 * 공개 게임 재접속 동작 검증. 예전에는 테스트 안에 복제한 로직을 검증했지만, 이제는 실제 소켓
 * 핸들러(session:restore, game:rps:*, disconnect)를 하네스로 돌린다.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

const bombKey = f => `bomb:${f.roomCode}:game`;
const bombState = (startTime, duration = 30_000) => JSON.stringify({
  currentPlayer: 'BETA-code', duration, startTime, currentQuiz: { category: 'math', question: 'q' },
});

test('Bomb: 복원된 잔여 시간은 서버 기준 경과 시간만큼 줄어든다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  await f.redis.set(bombKey(f), bombState(90_000));
  const restored = await f.call(0, 'session:restore', {});
  assert.equal(restored.activeGames.bomb.timer, 20);
});

test('Bomb: 만료된 게임의 잔여 시간은 0이다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 200_000 });
  await f.redis.set(bombKey(f), bombState(100_000));
  const restored = await f.call(0, 'session:restore', {});
  assert.equal(restored.activeGames.bomb.timer, 0);
});

test('재접속: 진행 중인 게임이 없으면 activeGames는 비어 있다', async t => {
  const f = await fixture(t);
  const restored = await f.call(0, 'session:restore', {});
  assert.deepEqual(restored.activeGames, {});
});

test('RPS: 끊긴 사용자의 진행 중인 판은 유예 뒤에 취소되고, 판이 없으면 아무 일도 없다', async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 300_000 });
  const cancelled = [];
  f.clients[1].on('game:rps:cancelled', e => cancelled.push(e));
  f.clients[0].disconnect();
  await flush();
  f.tick(200_000);
  await flush();
  assert.deepEqual(cancelled, [], '판이 없으면 취소 이벤트도 없다');

  const g = await fixture(t);
  assert.equal((await g.call(1, 'game:rps:start', { mode: 'single' })).ok, true);
  const seen = [];
  g.clients[1].on('game:rps:cancelled', e => seen.push(e));
  g.clients[0].disconnect();
  await flush();
  g.tick(150_001);
  await flush();
  assert.deepEqual(seen, [{ reason: 'player_disconnected', by: 'ALPHA-code' }]);
});

test('RPS: 실제 핸들러가 바위-가위 판의 승자를 가린다', async t => {
  const f = await fixture(t);
  assert.equal((await f.call(1, 'game:rps:start', { mode: 'single' })).ok, true);
  await f.call(0, 'game:rps:pick', { choice: 'rock' });
  await f.call(1, 'game:rps:pick', { choice: 'scissors' });
  await flush();
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0][2], 'ALPHA-code');
});
