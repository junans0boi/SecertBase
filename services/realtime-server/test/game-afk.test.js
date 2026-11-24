// game-afk 단독 테스트: 가짜 io / redis / timerApi로 감시기 자체를 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TURN_ACTION_MS, WARNING_AFTER_MS, createAfkWatcher, fingerprint } from '../src/game-afk.js';

function setup({ forfeit } = {}) {
  const store = new Map([['k', JSON.stringify({ turn: 'A', players: ['A', 'B'] })]]);
  const emitted = [];
  const log = [];
  const timers = new Set();
  const timerApi = {
    setTimeout(fn, delay) { const h = { fn, delay, unref() {} }; timers.add(h); return h; },
    clearTimeout(h) { timers.delete(h); },
  };
  const io = { to: () => ({ emit: (event, payload) => { emitted.push([event, payload]); log.push(`emit:${event}`); } }) };
  const redis = { get: async key => store.get(key) ?? null };
  const errors = [];
  const adapter = {
    key: () => 'k',
    waitingOn: s => s.turn,
    playersOf: s => s.players,
    forfeit: async (...args) => { log.push('forfeit'); if (forfeit) await forfeit(...args); },
  };
  const watcher = createAfkWatcher({
    io, redis, timerApi, withRoomLock: (_r, fn) => fn(), adapters: { g: adapter },
    logger: { error: m => errors.push(m) },
  });
  const fire = async delay => {
    for (const h of [...timers]) if (h.delay === delay) { timers.delete(h); h.fn(); }
    for (let i = 0; i < 10; i++) await new Promise(setImmediate);
  };
  return { watcher, emitted, log, errors, timers, fire, store };
}

test('fingerprint는 같은 문자열에 같은 값을 준다', () => {
  assert.equal(fingerprint('abc'), fingerprint('abc'));
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
});

test('경고는 한 번만, 상태가 그대로일 때만 나간다', async () => {
  const s = setup();
  await s.watcher.refresh('r', 'g');
  await s.fire(WARNING_AFTER_MS);
  assert.deepEqual(s.emitted.map(e => e[0]), ['game:afk:warning']);
});

test('refresh는 같은 상태에서 시계를 되돌리지 않는다', async () => {
  const s = setup();
  await s.watcher.refresh('r', 'g');
  const before = [...s.timers];
  await s.watcher.refresh('r', 'g');
  assert.deepEqual([...s.timers], before);
});

test('기권은 서버 상태를 확정(forfeit)한 뒤에 알린다', async () => {
  const s = setup();
  await s.watcher.refresh('r', 'g');
  await s.fire(TURN_ACTION_MS);
  assert.deepEqual(s.log, ['forfeit', 'emit:game:afk:forfeit']);
  assert.deepEqual(s.emitted[0][1], { gameType: 'g', loser: 'A', winner: 'B' });
});

test('forfeit이 실패하면 기권을 알리지 않고 감시를 다시 건다', async () => {
  let fail = true;
  const s = setup({ forfeit: async () => { if (fail) throw new Error('boom'); } });
  await s.watcher.refresh('r', 'g');
  await s.fire(TURN_ACTION_MS);
  assert.deepEqual(s.emitted, [], '실패하면 화면에 기권을 보이지 않는다');
  assert.equal(s.errors.length, 1);
  assert.equal(s.watcher.has('r', 'g'), true, '감시가 다시 걸린다');
  fail = false;
  await s.fire(TURN_ACTION_MS);
  assert.deepEqual(s.emitted.map(e => e[0]), ['game:afk:forfeit']);
});
