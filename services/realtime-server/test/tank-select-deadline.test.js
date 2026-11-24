import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

const key = f => `game:${f.roomCode}:tank`;
const load = async f => JSON.parse(await f.redis.get(key(f)));

async function startTank(t) {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: 10_000_000 });
  assert.equal((await f.call(0, 'game:tank:new', {})).ok, true);
  return f;
}

test('탱크: select 단계에서 한 명이 이탈해도 마감에 자동 배정되어 전투가 시작된다', async t => {
  const f = await startTank(t);
  assert.equal((await f.call(0, 'game:tank:select', { tankClass: 'turtle' })).ok, true);
  assert.equal((await load(f)).phase, 'select');
  f.tick(59_999);
  await flush();
  assert.equal((await load(f)).phase, 'select');
  f.tick(2);
  await flush();
  const state = await load(f);
  assert.equal(state.phase, 'aiming');
  assert.ok(state.players.every(p => p.tankClass));
  assert.equal(state.players[0].tankClass, 'turtle', '이미 고른 선택은 유지');
  assert.ok(state.turnDeadline > Date.now(), '조준 타이머가 이어서 걸린다');
});

test('탱크: 둘 다 안 골라도 마감 뒤 연속 시간 초과로 기권 처리된다', async t => {
  const f = await startTank(t);
  const ended = [];
  f.clients[0].on('game:tank:ended', e => ended.push(e));
  f.tick(60_001);
  await flush();
  for (let i = 0; i < 6 && ended.length === 0; i++) { f.tick(30_001); await flush(); }
  assert.equal(ended.length, 1);
  assert.equal(ended[0].reason, 'afk');
});

test('탱크: 마감 전에 둘이 모두 고르면 마감 타이머는 아무 일도 하지 않는다', async t => {
  const f = await startTank(t);
  await f.call(0, 'game:tank:select', { tankClass: 'turtle' });
  await f.call(1, 'game:tank:select', { tankClass: 'turtle' });
  const before = await load(f);
  assert.equal(before.phase, 'aiming');
  f.tick(29_000);
  await flush();
  assert.equal((await load(f)).turnNumber, before.turnNumber);
});

test('탱크: 재시작 뒤 재접속하면 select 마감이 다시 걸린다', async t => {
  const f = await startTank(t);
  assert.equal((await f.call(0, 'session:restore', {})).ok, true);
  f.tick(60_001);
  await flush();
  assert.equal((await load(f)).phase, 'aiming');
});
