/**
 * 전체 진행 (BE-11)
 * - "제안 시작" 한 번으로 ①~⑦을 차례로 실행한다. G1~G4에서 멈추지 않는다(P1).
 * - 뒤 단계는 앞 단계의 결과 파일을 읽고 시작한다. 없으면 시작하지 않는다("앞 단계 결과 없음").
 * - 실패하면 그 단계에서 멈추고, 완료된 단계의 결과는 보존한다. 실패한 단계부터 다시 실행할 수 있다.
 * - 특정 단계만 다시 실행하면, 영향을 받는 뒤 단계에 "다시 실행 필요"(stale)를 표시한다.
 * - 상태는 bid.json에 저장한다. 서버가 실행 중에 꺼졌다 켜지면 그 단계를 "실패"로 바꿔 다시 실행할 수 있게 한다.
 */
import type { StageState } from '../../../web/src/types';
import { STAGES } from '../../../web/src/types';
import { config } from '../config';
import { F, getBid, has, listBids, patchBid, runLog, STAGE_FILES } from '../store/bids';
import { HttpError, nowIso } from '../util';
import { runStage1 } from './stage1_rfp';
import { freshAiBids } from './common';
import { runStage2, runStage3 } from './stage23_fit';
import { runStage4 } from './stage4_strategy';
import { runStage5 } from './stage5_draft';
import { runStage6 } from './stage6_eval';
import { runStage7 } from './stage7_output';

const RUNNERS: Record<number, (bidId: string) => Promise<unknown>> = {
  1: runStage1,
  2: runStage2,
  3: runStage3,
  4: runStage4,
  5: runStage5,
  6: runStage6,
  7: runStage7,
};

const running = new Set<string>();
export const isRunning = (bidId: string) => running.has(bidId);

/** 앞 단계 결과 파일이 있는지 */
export function missingPrereq(bidId: string, stage: number): string[] {
  const miss: string[] = [];
  for (let s = 1; s < stage; s++) for (const f of STAGE_FILES[s]) if (!has(bidId, f)) miss.push(`${STAGES[s - 1].name}(${f})`);
  return miss;
}

function setStage(bidId: string, no: number, patch: Partial<StageState>) {
  patchBid(bidId, (b) => ({ ...b, stages: b.stages.map((s) => (s.no === no ? { ...s, ...patch } : s)) }));
}

export interface RunOptions {
  fromStage?: number;
  /** true면 fromStage 한 단계만 실행하고, 뒤 단계에 "다시 실행 필요"를 표시한다 */
  only?: boolean;
  /** 시험용(JM_TEST_HOOKS=1): 이 단계에서 일부러 실패 */
  failAt?: number;
  /** 저장된 AI 응답을 쓰지 않고 새로 실행 */
  noCache?: boolean;
}

export function startRun(bidId: string, opts: RunOptions = {}): { runNo: number; fromStage: number; toStage: number } {
  const bid = getBid(bidId);
  if (running.has(bidId)) throw new HttpError(409, '이미 실행 중입니다');
  const from = opts.fromStage ?? 1;
  if (!(from >= 1 && from <= 7)) throw new HttpError(400, '단계 번호는 1~7입니다');
  const to = opts.only ? from : 7;
  if (from === 1 && !has(bidId, F.manifest)) throw new HttpError(409, '원본 자료가 없습니다');
  const miss = missingPrereq(bidId, from);
  if (miss.length) throw new HttpError(409, `앞 단계 결과 없음 — ${miss.join(', ')}`, 'PREREQ_MISSING');
  if (opts.failAt && !config.testHooks) throw new HttpError(400, '시험 훅이 꺼져 있습니다 (JM_TEST_HOOKS=1)');

  const runNo = from === 1 ? bid.runCount + 1 : Math.max(1, bid.runCount);
  patchBid(bidId, (b) => ({
    ...b,
    runCount: runNo,
    stages: b.stages.map((s) => (s.no >= from && s.no <= to ? { no: s.no, status: '대기' } : s)),
    job: { runNo, fromStage: from, toStage: to, currentStage: from, startedAt: nowIso(), status: '진행 중' },
  }));
  running.add(bidId);
  if (opts.noCache) freshAiBids.add(bidId);
  runLog(bidId, { event: 'start', runNo, from, to, noCache: !!opts.noCache });
  void execute(bidId, from, to, !!opts.only, opts.failAt)
    .catch((e: Error) => {
      // 상태 저장 자체가 실패해도 서버는 살아 있어야 한다
      console.error(`[실행 오류] ${bidId}:`, e);
      try {
        runLog(bidId, { event: 'orchestrator-error', error: e.message });
        patchBid(bidId, (b) => ({ ...b, stages: b.stages.map((s) => (s.status === '진행 중' ? { ...s, status: '실패', error: e.message } : s)), job: b.job ? { ...b.job, status: '실패' } : b.job }));
      } catch {
        /* 기록도 못 하면 다음 시작 때 recoverInterrupted가 정리한다 */
      }
    })
    .finally(() => {
    running.delete(bidId);
    freshAiBids.delete(bidId);
  });
  return { runNo, fromStage: from, toStage: to };
}

async function execute(bidId: string, from: number, to: number, only: boolean, failAt?: number) {
  const t0 = Date.now();
  for (let no = from; no <= to; no++) {
    patchBid(bidId, (b) => ({ ...b, job: b.job ? { ...b.job, currentStage: no } : b.job }));
    setStage(bidId, no, { status: '진행 중', startedAt: nowIso(), error: undefined, stale: undefined, finishedAt: undefined });
    const ts = Date.now();
    try {
      const miss = missingPrereq(bidId, no);
      if (miss.length) throw new Error(`앞 단계 결과 없음 — ${miss.join(', ')}`);
      if (failAt === no) throw new Error('(시험) 일부러 일으킨 실패 — 앞 단계 결과는 보존됨');
      await RUNNERS[no](bidId);
      setStage(bidId, no, { status: '완료', finishedAt: nowIso() });
      runLog(bidId, { event: 'stage-done', stage: no, ms: Date.now() - ts });
      if (no === 5) {
        // 첫 전체 초안까지 걸린 시간 (BE-11, INT-03)
        patchBid(bidId, (b) => (b.metrics?.firstDraftMs || from !== 1 ? b : { ...b, metrics: { ...b.metrics, firstDraftMs: Date.now() - t0, firstDraftAt: nowIso() } }));
      }
    } catch (e) {
      const msg = (e as Error).message;
      setStage(bidId, no, { status: '실패', error: msg, finishedAt: nowIso() });
      patchBid(bidId, (b) => ({ ...b, job: b.job ? { ...b.job, status: '실패', currentStage: no, finishedAt: nowIso() } : b.job }));
      runLog(bidId, { event: 'stage-failed', stage: no, error: msg, stack: (e as Error).stack?.split('\n').slice(0, 4).join(' | ') });
      return;
    }
  }
  patchBid(bidId, (b) => ({
    ...b,
    // 한 단계만 다시 실행했으면, 이미 결과가 있던 뒤 단계는 낡은 결과다
    stages: only ? b.stages.map((s) => (s.no > to && (s.status === '완료' || s.stale) ? { ...s, stale: true } : s)) : b.stages,
    job: b.job ? { ...b.job, status: '완료', currentStage: null, finishedAt: nowIso() } : b.job,
  }));
  runLog(bidId, { event: 'done', from, to, ms: Date.now() - t0 });
}

/** 서버 시작 시: 실행 중이던 단계는 멈춘 것으로 본다 */
export function recoverInterrupted() {
  for (const b of listBids()) {
    if (!b.stages.some((s) => s.status === '진행 중') && b.job?.status !== '진행 중') continue;
    patchBid(b.id, (x) => ({
      ...x,
      stages: x.stages.map((s) => (s.status === '진행 중' ? { ...s, status: '실패', error: '서버가 중단되어 멈춤 — 이 단계부터 다시 실행하세요', finishedAt: nowIso() } : s)),
      job: x.job ? { ...x.job, status: '실패', finishedAt: nowIso() } : x.job,
    }));
  }
}

export function stageStatus(bidId: string) {
  const b = getBid(bidId);
  const cur = b.stages.find((s) => s.status === '진행 중');
  return { running: running.has(bidId), currentStage: cur?.no ?? b.job?.currentStage ?? null, job: b.job ?? null, stages: b.stages, metrics: b.metrics ?? {} };
}
