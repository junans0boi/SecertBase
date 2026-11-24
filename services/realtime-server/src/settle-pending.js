// settle-pending.js — 판돈 정산 장부(pending 기록)와 재시도.
//
// 정산을 시작하기 전에 `settle:pending:{gameRef}`를 Redis에 남기고, 정산이 성공했을 때만 지운다.
// 판 상태는 정산 성공 여부와 상관없이 정리되므로(다음 판을 막지 않는다) 실패한 정산의 유일한
// 근거가 이 기록이다. 서버 시작 시와 같은 방의 다음 판 시작 시 남은 기록을 다시 정산한다.
// 이중 지급은 transferGameReward의 gameRef 멱등성(wallet_transactions.ref_id)이 막는다.

export const PENDING_INDEX_KEY = "settle:pending:index";
export const PENDING_TTL_SEC = 7 * 24 * 60 * 60;
// 영구 오류(탈퇴한 사용자 등)로 영원히 재시도하지 않도록 상한을 둔다. 기록은 TTL까지 남는다.
export const MAX_SETTLE_ATTEMPTS = 20;

export const pendingKey = (gameRef) => `settle:pending:${gameRef}`;

/** 정산 직전에 호출. 기록이 이미 있으면 시도 횟수를 이어받는다. */
export async function recordPendingSettlement(redis, record) {
  if (!record?.gameRef) return;
  try {
    const key = pendingKey(record.gameRef);
    let attempts = 0;
    const existing = await redis.get(key);
    if (existing) {
      try { attempts = Number(JSON.parse(existing).attempts) || 0; } catch { /* 깨진 기록은 덮어쓴다 */ }
    }
    await redis.set(
      key,
      JSON.stringify({ ...record, attempts: attempts + 1, createdAt: record.createdAt ?? Date.now() }),
      "EX",
      PENDING_TTL_SEC,
    );
    await redis.sadd(PENDING_INDEX_KEY, record.gameRef);
  } catch (err) {
    // 장부를 못 써도 정산 자체는 시도한다.
    console.error(`[settle] pending record failed for ${record.gameRef}: ${err?.message ?? err}`);
  }
}

/** 정산 성공 시 호출. */
export async function clearPendingSettlement(redis, gameRef) {
  if (!gameRef) return;
  try {
    await redis.del(pendingKey(gameRef));
    await redis.srem(PENDING_INDEX_KEY, gameRef);
  } catch (err) {
    console.error(`[settle] pending clear failed for ${gameRef}: ${err?.message ?? err}`);
  }
}

/**
 * 남은 pending 정산을 다시 시도한다. roomCode를 주면 그 방 것만.
 * settle(record) → { ok } 를 돌려주는 함수를 주입한다(성공하면 settle 쪽에서 기록을 지운다).
 * 같은 gameRef의 동시 재시도는 한 번만 돈다.
 */
const inFlight = new Set();
export async function retryPendingSettlements(redis, settle, { roomCode = null, logger = console } = {}) {
  let refs;
  try {
    refs = await redis.smembers(PENDING_INDEX_KEY);
  } catch (err) {
    logger.error(`[settle] pending index read failed: ${err?.message ?? err}`);
    return { retried: 0, settled: 0, failed: 0 };
  }
  const summary = { retried: 0, settled: 0, failed: 0 };
  for (const gameRef of refs ?? []) {
    if (inFlight.has(gameRef)) continue;
    let record;
    try {
      const raw = await redis.get(pendingKey(gameRef));
      if (!raw) { await redis.srem(PENDING_INDEX_KEY, gameRef); continue; }
      record = JSON.parse(raw);
    } catch {
      await redis.srem(PENDING_INDEX_KEY, gameRef).catch(() => {});
      continue;
    }
    if (roomCode && record.roomCode !== roomCode) continue;
    if ((Number(record.attempts) || 0) >= MAX_SETTLE_ATTEMPTS) {
      logger.error(`[settle] giving up on ${gameRef} after ${record.attempts} attempts; manual review needed`);
      continue;
    }
    inFlight.add(gameRef);
    summary.retried += 1;
    try {
      const result = await settle(record);
      if (result?.ok) summary.settled += 1;
      else summary.failed += 1;
    } catch (err) {
      summary.failed += 1;
      logger.error(`[settle] retry failed for ${gameRef}: ${err?.message ?? err}`);
    } finally {
      inFlight.delete(gameRef);
    }
  }
  return summary;
}

/** keyPrefix가 붙은 ioredis에서도 같은 키 이름을 돌려주는 SCAN. 시작 시 한 번 쓴다. */
export async function scanKeys(redis, pattern) {
  const rawPrefix = redis?.options?.keyPrefix;
  const prefix = typeof rawPrefix === "string" ? rawPrefix : "";
  const found = new Set();
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}${pattern}`, "COUNT", 200);
    cursor = String(next);
    for (const key of keys ?? []) found.add(prefix && key.startsWith(prefix) ? key.slice(prefix.length) : key);
  } while (cursor !== "0");
  return [...found];
}
