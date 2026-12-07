/**
 * 서버 설정. 모든 값은 환경 변수로 바꿀 수 있다 (server/README.md 참고).
 */
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');

const env = (k: string, d: string) => process.env[k] ?? d;

export const config = {
  /** 데이터 폴더: bids/, profile/ */
  dataDir: path.resolve(env('JM_DATA_DIR', path.join(SERVER_ROOT, 'data'))),
  host: env('JM_HOST', '127.0.0.1'),
  port: Number(env('JM_PORT', '8787')),
  /** 접속 허용 주소 (BE-13, PRD 12절 2번 확정 전까지 이 PC만) — 쉼표 구분, IPv4·IPv6 */
  allowIps: env('JM_ALLOW_IPS', '127.0.0.1,::1,::ffff:127.0.0.1').split(',').map((s) => s.trim()).filter(Boolean),
  /** AI 실행 방식 (PRD 12절 1번): claude-cli = 기존 Claude 구독으로 Claude Code 헤드리스 실행 (권장안 가) */
  aiProvider: env('JM_AI', 'claude-cli') as 'claude-cli' | 'off',
  aiModel: env('JM_AI_MODEL', 'opus'),
  aiTimeoutMs: Number(env('JM_AI_TIMEOUT_MS', String(15 * 60 * 1000))),
  aiConcurrency: Number(env('JM_AI_CONCURRENCY', '4')),
  /** 같은 입력이면 같은 응답을 다시 쓴다 (재현성·비용). 0이면 끈다 */
  aiCache: env('JM_AI_CACHE', '1') !== '0',
  /** AI 호출 작업 폴더 — 프로젝트 밖(CLAUDE.md·도구 설정이 섞이지 않게) */
  aiWorkDir: path.join(os.tmpdir(), 'jm-proposal-ai'),
  python: env('JM_PYTHON', 'python'),
  /** 시험용 훅(일부러 실패 등). 운영에서는 끈다 */
  testHooks: env('JM_TEST_HOOKS', '0') === '1',
  /** 첫 시작 시 프로필을 2026 운영제안서 기반 카드로 채운다 */
  seedProfile: env('JM_SEED_PROFILE', '1') !== '0',
  company: '제이엠커리어',
  /** 관계사 — 별도 법인. 자사 직접 실적으로 합산하지 않는다 */
  affiliates: ['위너스제이엠', '제이엠코아', '미래솔'],
};
