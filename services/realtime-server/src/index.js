import { config } from './config.js';
import { redis } from './redis.js';
import apiRoutes, { notesService } from './routes.js';
import { registerSocketHandlers } from './socket.js';
import { createRealtimeServer } from './app/create-realtime-server.js';
import { assertSchemaReady } from './schema-readiness.js';
import cron from 'node-cron';
import { query } from './db.js';
import { businessDate } from './business-date.js';
import { notifier } from './modules/notifications/index.js';
import { startTodayLoopScheduler } from './modules/notifications/notifier.js';
import { startReminderScheduler } from './modules/notifications/reminders.js';
import { startNotesScheduler } from './modules/notes/scheduler.js';

// 개별 요청 실패가 프로세스 전체를 종료시키지 않도록 마지막 방어선을 둔다.
process.on('unhandledRejection', (reason) => {
  console.error('[process] unhandledRejection:', reason?.stack ?? reason);
});
process.on('uncaughtException', (err) => {
  console.error('[process] uncaughtException:', err?.stack ?? err);
});

const realtime = createRealtimeServer({
  config,
  redis,
  routes: apiRoutes,
  registerSocketHandlers,
});

await assertSchemaReady();

startTodayLoopScheduler({ cron, queryFn: query, redis, notifier, businessDate });
startReminderScheduler({ cron, queryFn: query, redis, notifier });
startNotesScheduler({ cron, service: notesService });

// 접속을 받기 전에 재시작 복구(정산 재시도·타이머·정리 유예)를 건다. 오래 걸려도 서버 시작은 막지 않는다.
await Promise.race([
  Promise.resolve(realtime.recover?.()).catch((err) => console.error('[recover] failed:', err?.message ?? err)),
  new Promise((resolve) => setTimeout(resolve, 5000).unref()),
]);

realtime.httpServer.listen(config.PORT, () => {
  console.log(`Secret Base realtime server listening on :${config.PORT}`);
  console.log(`REST API available at http://localhost:${config.PORT}/api`);
});
