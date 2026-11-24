import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, flush } from './support/socket-harness.js';

test('lobby:start 연타는 한 번만 시작된다', async t => {
  const f = await fixture(t);
  await f.call(0, 'game:lobby:join', { gameType: 'uno' });
  await f.call(1, 'game:lobby:join', { gameType: 'uno' });
  const started = [];
  f.clients[1].on('game:lobby:started', e => started.push(e));
  const acks = await Promise.all([
    f.call(0, 'game:lobby:start', { gameType: 'uno' }),
    f.call(0, 'game:lobby:start', { gameType: 'uno' }),
    f.call(0, 'game:lobby:start', { gameType: 'uno' }),
  ]);
  await flush();
  assert.equal(started.length, 1, 'started 이벤트는 한 번');
  assert.equal(acks.filter(a => a.ok).length, 1);
  assert.deepEqual(acks.filter(a => !a.ok).map(a => a.reason), ['lobby_not_found', 'lobby_not_found']);
});

test('select_character와 start가 겹쳐도 시작 뒤 선택이 로비를 되살리지 않는다', async t => {
  const f = await fixture(t);
  await f.call(0, 'game:lobby:join', { gameType: 'marble' });
  await f.call(1, 'game:lobby:join', { gameType: 'marble' });
  const [start, select] = await Promise.all([
    f.call(0, 'game:lobby:start', { gameType: 'marble' }),
    f.call(1, 'game:lobby:select_character', { gameType: 'marble', character: 'k' }),
  ]);
  await flush();
  assert.equal(start.ok, true);
  assert.ok(select.ok || select.reason === 'lobby_not_found', JSON.stringify(select));
  assert.equal(await f.redis.get(`lobby:${f.roomCode}:marble`), null, '시작된 로비는 되살아나지 않는다');
});
