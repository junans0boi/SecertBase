// 정산 실패 복구(서버 안정화 1): 정산이 실패해도 판은 정리되고, 남은 pending 기록을 서버 시작 시와
// 같은 방의 다음 판 시작 시 다시 정산한다. gameRef 멱등성 덕에 이중 지급은 없다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { boundary, fixture, flush } from './support/socket-harness.js';

const A = 'ALPHA-code';
const B = 'BETA-code';
const card = (color, value, suffix = 'x') => ({ color, value, id: `${color ?? 'wild'}-${value}-${suffix}` });
const unoKey = f => `uno:${f.roomCode}:game`;
const pendingKey = ref => `settle:pending:${ref}`;

/** 메모리 지갑. wallet.fail = true 이면 이체가 실패한다. */
function installWallet(t, { balances = { 11: 10000, 22: 10000 } } = {}) {
  const baseQuery = boundary.query;
  const baseTx = boundary.transaction;
  const wallet = { balances: { ...balances }, transfers: [], refs: new Set(), fail: false, attempts: 0 };
  boundary.query = async (sql, params) => {
    if (sql.includes('SELECT UserId FROM Users WHERE UserCode')) return { rows: [{ UserId: params[0] === A ? 11 : 22 }] };
    return baseQuery(sql, params);
  };
  boundary.transaction = async run => baseTx(conn => run({
    execute: async (sql, params) => {
      if (wallet.fail && sql.includes('wallets')) { wallet.attempts++; throw new Error('wallet down'); }
      if (sql.includes('INSERT IGNORE INTO wallets')) return [[]];
      if (sql.includes('FROM wallet_transactions')) return [wallet.refs.has(params[0]) ? [{ id: 1 }] : []];
      if (sql.includes('SELECT balance FROM wallets')) return [[{ balance: wallet.balances[params[0]] }]];
      if (sql.includes('UPDATE wallets SET balance')) { wallet.balances[params[1]] = params[0]; return [[]]; }
      if (sql.includes('INSERT INTO wallet_transactions')) {
        wallet.transfers.push({ user: params[0], delta: params[1], ref: params[4] });
        wallet.refs.add(params[4]);
        return [[]];
      }
      return conn.execute(sql, params);
    },
  }));
  t.after(() => { boundary.query = baseQuery; boundary.transaction = baseTx; });
  return wallet;
}

async function startUno(f, stake) {
  await f.call(0, 'game:lobby:join', { gameType: 'uno' });
  await f.call(1, 'game:lobby:join', { gameType: 'uno' });
  if (stake) {
    assert.equal((await f.call(0, 'game:lobby:set_stake', { gameType: 'uno', stake })).ok, true);
    assert.equal((await f.call(1, 'game:lobby:ready', { gameType: 'uno', ready: true })).ok, true);
  }
  assert.equal((await f.call(0, 'game:lobby:start', { gameType: 'uno' })).ok, true);
  await flush();
  return JSON.parse(await f.redis.get(unoKey(f)));
}

/** 원카드 판을 B의 승리 직전으로 만들고 마지막 카드를 낸다. */
async function finishUnoWithB(f, game) {
  game.currentPlayer = B;
  game.discardPile = [card('blue', '7')];
  game.hands[B] = [card('blue', '1')];
  await f.redis.set(unoKey(f), JSON.stringify(game), 'EX', 3600);
  assert.equal((await f.call(1, 'game:uno:play', { cardId: 'blue-1-x' })).ok, true);
  await flush();
}

async function finishUnoThenRetry(t, { failLookups = false } = {}) {
  const f = await fixture(t);
  const wallet = installWallet(t);
  const game = await startUno(f, 100);
  wallet.fail = true;
  if (failLookups) {
    const base = boundary.query;
    boundary.query = async (sql, params) => {
      if (sql.includes('SELECT UserId FROM Users WHERE UserCode')) throw new Error('db down');
      return base(sql, params);
    };
    t.after(() => { boundary.query = base; });
  }
  await finishUnoWithB(f, game);
  return { f, wallet, gameId: game.gameId };
}

test('onecard: a failed wallet settlement leaves a pending record, and the finished state never blocks a new game', async t => {
  const { f, wallet, gameId } = await finishUnoThenRetry(t);
  assert.equal(await f.redis.get(unoKey(f)), null);
  const pending = JSON.parse(await f.redis.get(pendingKey(`uno:${gameId}`)));
  assert.equal(pending.winnerId, B);
  assert.equal(pending.loserId, A);
  assert.equal(pending.stake, 100);
  assert.equal(wallet.transfers.length, 0);
});

test('onecard: the next game in the same room retries the pending settlement exactly once', async t => {
  const { f, wallet, gameId } = await finishUnoThenRetry(t);
  wallet.fail = false;
  await startUno(f, 0);
  await flush();
  assert.equal(wallet.transfers.length, 2, 'winner and loser rows');
  assert.ok(wallet.transfers.every(x => x.ref === `uno:${gameId}`));
  assert.equal(wallet.balances[22], 10100);
  assert.equal(wallet.balances[11], 9900);
  assert.equal(await f.redis.get(pendingKey(`uno:${gameId}`)), null, 'cleared after success');
  assert.deepEqual(await f.redis.smembers('settle:pending:index'), []);
});

test('onecard: a failing user lookup before settlement still records a pending settlement', async t => {
  const { f, gameId } = await finishUnoThenRetry(t, { failLookups: true });
  assert.ok(await f.redis.get(pendingKey(`uno:${gameId}`)), 'stake must not be lost to a lookup failure');
});

test('the retry is idempotent: a settlement that already landed is not paid twice', async t => {
  const { f, wallet, gameId } = await finishUnoThenRetry(t);
  // 정산은 실제로 반영됐지만 성공 응답을 놓친 상황: 같은 ref가 이미 지갑에 있다.
  wallet.refs.add(`uno:${gameId}`);
  wallet.fail = false;
  await startUno(f, 0);
  await flush();
  assert.equal(wallet.transfers.length, 0);
  assert.equal(await f.redis.get(pendingKey(`uno:${gameId}`)), null);
});

test('a retry that fails again keeps the record for the next attempt', async t => {
  const { f, wallet, gameId } = await finishUnoThenRetry(t);
  await startUno(f, 0);
  await flush();
  assert.ok(await f.redis.get(pendingKey(`uno:${gameId}`)));
  assert.ok(wallet.attempts >= 2);
});

test('tank: a failed settlement is recorded and later recovered', async t => {
  const f = await fixture(t);
  const wallet = installWallet(t);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  await f.call(0, 'game:tank:new', {});
  await f.call(0, 'game:tank:select', { tankClass: 'turtle' });
  await f.call(1, 'game:tank:select', { tankClass: 'turtle' });
  const key = `game:${f.roomCode}:tank`;
  const game = JSON.parse(await f.redis.get(key));
  game.stake = 100;
  await f.redis.set(key, JSON.stringify(game));
  wallet.fail = true;
  for (let i = 0; i < 3; i++) {
    f.tick(30_001);
    await flush();
    if (i < 2) { await f.call(1, 'game:tank:fire', { angle: 90, power: 1 }); await flush(); }
  }
  assert.equal(await f.redis.get(key), null);
  const ref = `tank:${game.gameId}`;
  assert.ok(await f.redis.get(pendingKey(ref)), 'tank settlement failure is recorded');
  wallet.fail = false;
  await startUno(f, 0);
  await flush();
  assert.deepEqual(wallet.transfers.map(x => x.ref), [ref, ref]);
  assert.equal(await f.redis.get(pendingKey(ref)), null);
});

test('server start recovery retries pending settlements', async t => {
  const f = await fixture(t);
  const wallet = installWallet(t);
  await f.redis.set(pendingKey('yut:g1'), JSON.stringify({
    roomCode: f.roomCode, winnerId: A, loserId: B, stake: 50, gameRef: 'yut:g1', attempts: 1,
    winnerNumericId: 11, loserNumericId: 22, catchBonus: 0, preStreak: 0,
  }));
  await f.redis.sadd('settle:pending:index', 'yut:g1');
  const result = await f.recover();
  assert.equal(result.settlements.settled, 1);
  assert.equal(wallet.balances[11], 10050);
  assert.equal(await f.redis.get(pendingKey('yut:g1')), null);
});
