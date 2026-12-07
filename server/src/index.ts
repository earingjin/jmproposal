/**
 * 서버 시작. 기본은 이 PC에서만 접속(127.0.0.1). 다른 곳에서 쓰려면 JM_HOST와 JM_ALLOW_IPS를 함께 정한다(BE-13).
 */
import { serve } from '@hono/node-server';
import type { IncomingMessage } from 'node:http';
import { Hono } from 'hono';
import { config } from './config';
import { app } from './app';
import { ensureDir, bidsRoot, profileRoot } from './store/fsStore';
import { initProfile } from './store/profile';
import { recoverInterrupted } from './engine/orchestrator';

process.on('unhandledRejection', (e) => console.error('[처리되지 않은 오류]', e));
process.on('uncaughtException', (e) => console.error('[처리되지 않은 예외]', e));

ensureDir(bidsRoot());
ensureDir(profileRoot());
await initProfile();
recoverInterrupted();

/** 허용되지 않은 주소에서 온 요청은 막는다 */
const root = new Hono<{ Bindings: { incoming: IncomingMessage } }>();
root.use('*', async (c, next) => {
  const ip = c.env.incoming.socket.remoteAddress ?? '';
  if (!config.allowIps.includes(ip) && !config.allowIps.includes('*')) return c.json({ error: `접속이 허용되지 않은 위치입니다 (${ip})` }, 403);
  await next();
});
root.route('/', app);

const server = serve({ fetch: root.fetch, hostname: config.host, port: config.port }, (i) => {
  console.log(`JM 제안 지원 서버 — http://${config.host}:${i.port}  (AI: ${config.aiProvider}/${config.aiModel}, 데이터: ${config.dataDir})`);
});
// AI 처리(다시 쓰기·재평가·출력)는 몇 분 걸릴 수 있다
(server as unknown as { requestTimeout: number; headersTimeout: number }).requestTimeout = 0;
