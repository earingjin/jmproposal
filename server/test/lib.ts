/**
 * 백엔드 완료 조건(PRD 6절) 시험 도구.
 * 시험마다 test/.tmp/<이름>/ 데이터 폴더와 포트로 서버를 띄우고, HTTP로만 확인한다.
 * 참고 원본(ref1/)은 저장소에 없으므로 이 PC에서만 돈다.
 */
import { spawn, execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, setGlobalDispatcher } from 'undici';
// AI 처리(재평가·다시 쓰기)는 5분을 넘길 수 있다 — 시험 쪽 대기 제한을 푼다
setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0, pipelining: 0 }));

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER = path.resolve(here, '..');
export const ROOT = path.resolve(SERVER, '..');
export const REF1 = path.join(ROOT, 'ref1');
export const RFP_PDF = path.join(REF1, '2. 제안요청서(2026 관광일자리센터 및 취업지원서비스 운영 대행).pdf');
export const PAST_PDF = path.join(REF1, '[제안서] 2026 관광일자리센터 및 취업지원서비스 운영 대행_제이엠커리어_2025.12.22.pdf');
export const TMP = path.join(here, '.tmp');

export interface Srv {
  base: string;
  dataDir: string;
  proc: ChildProcess;
  stop: () => Promise<void>;
}

export async function startServer(name: string, port: number, env: Record<string, string> = {}, opts: { fresh?: boolean } = {}): Promise<Srv> {
  const dataDir = path.join(TMP, name);
  // 처음부터: 데이터는 지우되 AI 응답 캐시는 남긴다(같은 입력이면 같은 응답 — 시험 시간 단축)
  if (opts.fresh && fs.existsSync(dataDir)) for (const f of fs.readdirSync(dataDir)) if (f !== '.ai-cache') fs.rmSync(path.join(dataDir, f), { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const proc = spawn(process.execPath, [path.join(SERVER, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/index.ts'], {
    cwd: SERVER,
    env: { ...process.env, JM_DATA_DIR: dataDir, JM_PORT: String(port), JM_TEST_HOOKS: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const logs: string[] = [];
  const logFile = path.join(TMP, `${name}.server.log`);
  const tee = (d: Buffer) => {
    logs.push(String(d));
    fs.appendFileSync(logFile, d);
  };
  proc.stdout!.on('data', tee);
  proc.stderr!.on('data', tee);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) break;
    } catch {
      /* 아직 */
    }
    if (proc.exitCode !== null) throw new Error(`서버 시작 실패:\n${logs.join('')}`);
    await sleep(200);
  }
  return {
    base,
    dataDir,
    proc,
    stop: () =>
      new Promise((res) => {
        if (proc.exitCode !== null) return res();
        proc.once('exit', () => res());
        proc.kill();
      }),
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function req<T = any>(srv: Srv, method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const r = await fetch(srv.base + url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* 파일 등 */
  }
  return { status: r.status, data };
}
export const GET = <T = any>(s: Srv, u: string) => req<T>(s, 'GET', u);
export const POST = <T = any>(s: Srv, u: string, b?: unknown) => req<T>(s, 'POST', u, b ?? {});

export async function upload(srv: Srv, bidId: string, file: string, kind: string, category: string, fileName = path.basename(file)): Promise<any> {
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(file)]), fileName);
  fd.append('kind', kind);
  fd.append('category', category);
  const r = await fetch(`${srv.base}/api/bids/${bidId}/sources`, { method: 'POST', body: fd });
  const data = await r.json();
  if (r.status !== 201) throw new Error(`업로드 실패 ${r.status}: ${JSON.stringify(data)}`);
  return data;
}

/** 실행이 끝날 때까지 기다린다 */
export async function waitRun(srv: Srv, bidId: string, timeoutMs = 60 * 60 * 1000, log = true) {
  const t0 = Date.now();
  let last = '';
  for (;;) {
    const { data } = await GET(srv, `/api/bids/${bidId}/status`);
    const line = data.stages.map((s: any) => `${s.no}:${s.status}${s.stale ? '*' : ''}`).join(' ');
    if (log && line !== last) console.log(`   [${Math.round((Date.now() - t0) / 1000)}s] ${line}`);
    last = line;
    if (!data.running) return data;
    if (Date.now() - t0 > timeoutMs) throw new Error('실행 시간 초과');
    await sleep(3000);
  }
}

/* ───────── 결과 기록 ───────── */
export interface Check {
  id: string;
  ok: boolean;
  note: string;
}
export const results: Check[] = [];
export function check(id: string, ok: boolean, note: string) {
  results.push({ id, ok, note });
  console.log(`${ok ? '  ✔' : '  ✘'} ${id} — ${note}`);
}
export function saveResults(name: string) {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, `${name}.results.json`), JSON.stringify(results, null, 2));
}

/** 독립 대조용: pypdf로 쪽 텍스트를 읽는다 (추출에 쓴 pdfplumber와 다른 라이브러리) */
export function pypdfPages(file: string): string[] {
  const out = execFileSync('python', ['-I', '-X', 'utf8', '-c', 'import sys,json,pypdf;r=pypdf.PdfReader(sys.argv[1]);print(json.dumps([p.extract_text() or "" for p in r.pages]))', file], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.toString('utf8'));
}
export const squash = (s: string) => s.replace(/[\s ]/g, '');

export function hashTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) out[f] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  }
  return out;
}

export function python(code: string, ...args: string[]) {
  return execFileSync('python', ['-I', '-X', 'utf8', '-c', code, ...args], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).toString('utf8');
}
