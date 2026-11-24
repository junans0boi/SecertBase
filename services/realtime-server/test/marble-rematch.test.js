import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

const A = 'ALPHA-code';
const B = 'BETA-code';
const key = f => `marble:${f.roomCode}:game`;

test('마블: 종료로 판 키가 지워져도 재대결은 직전 캐릭터 선택을 유지한다', async t => {
  const f = await fixture(t);
  const first = await f.call(0, 'game:marble:new', { characters: { [A]: 'k', [B]: 'ria' } });
  assert.equal(first.ok, true, JSON.stringify(first));
  await f.redis.del(key(f)); // 종료 처리(정상 종료·기권 모두 판 키를 지운다)
  assert.equal((await f.call(1, 'game:restart:request', { gameType: 'marble' })).ok, true);
  assert.equal((await f.call(0, 'game:restart:respond', { accept: true, gameType: 'marble' })).ok, true);
  await flush();
  const next = JSON.parse(await f.redis.get(key(f)));
  assert.deepEqual(next.characters, { [A]: 'k', [B]: 'ria' });
});

test('마블: 이전 판이 없으면 재대결 캐릭터는 빈 값이다', async t => {
  const f = await fixture(t);
  assert.equal((await f.call(1, 'game:restart:request', { gameType: 'marble' })).ok, true);
  assert.equal((await f.call(0, 'game:restart:respond', { accept: true, gameType: 'marble' })).ok, true);
  await flush();
  assert.deepEqual(JSON.parse(await f.redis.get(key(f))).characters, {});
});
