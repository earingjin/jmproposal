/**
 * 파일 저장소 (BE-01). 입찰 1건 = 폴더 1개, 폴더 구조는 PLAN 6.1을 따른다.
 *
 *   data/bids/<입찰 ID>/
 *     bid.json                 입찰 (ID, 사업명, 발주기관, 마감일, 단계별 상태, 생성일)
 *     source/                  원본 자료 — 등록 후 바꾸지 않는다 (manifest.json, inputs.json은 목록·사람의 입력)
 *     1_rfp/                   ① RFP 분석서, 문서 추출 결과(extract/)
 *     2_fit/                   ②③ 적합도 요약, 강점 매핑, G2 근거 판단
 *     3_strategy/              ④ 전략 후보, 핵심 메시지
 *     4_draft/                 ⑤ 목차, 페이지(pages/), 직전 판(history/), 내부 메모(notes/)
 *     5_eval/                  ⑥ 규칙 검사, 모의 평가, 약점, 약속 목록
 *     6_out/                   ⑦ 산출물
 *     checks.json              확인 필요 목록
 *     decisions.jsonl          결정 기록 (추가만 한다)
 *     logs/                    AI 호출 기록, 실행 기록
 *   data/profile/              사업영역 프로필 (입찰과 분리)
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';

export const BID_DIRS = ['source', '1_rfp', '2_fit', '3_strategy', '4_draft', '4_draft/pages', '4_draft/history', '4_draft/notes', '5_eval', '6_out', 'logs'] as const;

export const bidsRoot = () => path.join(config.dataDir, 'bids');
export const profileRoot = () => path.join(config.dataDir, 'profile');

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
export function bidDir(bidId: string) {
  if (!SAFE_ID.test(bidId)) throw new Error(`잘못된 입찰 ID: ${bidId}`);
  return path.join(bidsRoot(), bidId);
}
export const bidPath = (bidId: string, ...p: string[]) => path.join(bidDir(bidId), ...p);

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson<T>(file: string, fallback: T): T {
  for (let i = 0; ; i++) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return fallback;
      // Windows: 이름 바꾸기와 겹친 순간의 일시적 오류
      if (['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '') && i < 50) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        continue;
      }
      throw e;
    }
  }
}

/**
 * 원자적 쓰기: 임시 파일에 쓰고 이름을 바꾼다 (쓰는 도중 꺼져도 파일이 깨지지 않는다).
 * Windows에서는 다른 요청이 같은 파일을 읽는 순간 이름 바꾸기가 EPERM·EBUSY로 실패할 수 있어 잠깐 기다렸다 다시 한다.
 */
let tmpSeq = 0;
function atomicWrite(file: string, data: string | Buffer) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${tmpSeq++}.tmp`;
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '') || i >= 50) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}
export function writeJson(file: string, value: unknown) {
  atomicWrite(file, JSON.stringify(value, null, 2));
}
export function writeText(file: string, text: string | Buffer) {
  atomicWrite(file, text);
}

export function appendJsonl(file: string, value: unknown) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(value) + '\n', 'utf8');
}

export function readJsonl<T>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);
}

export const exists = (file: string) => fs.existsSync(file);

export function removeDirContents(dir: string) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}

export function listDir(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}
