import { useEffect, useState } from 'react';
import type { Bid, Decision, Gate, StageState } from '../types';
import { GATES, STAGES } from '../types';

/**
 * A단계: ①~⑦ 진행을 시간 지연으로 흉내 낸다 (FE-03).
 * 진행 상태는 시작 시각으로부터 계산하므로 새로 고침해도 처음으로 돌아가지 않는다.
 */
export function deriveStages(bid: Bid, now: number): { stages: StageState[]; finished: boolean; running: boolean } {
  const run = bid.run;
  if (!run) return { stages: bid.stages, finished: false, running: false };
  const idx = Math.max(0, Math.floor((now - run.startedAt) / run.stageMs));
  const lastStage = STAGES.length;
  let finished = false;
  const stages: StageState[] = STAGES.map((s) => {
    const prev = bid.stages.find((x) => x.no === s.no) ?? { no: s.no, status: '대기' as const };
    if (s.no < run.fromStage) return prev;
    const k = s.no - run.fromStage;
    const failK = run.failStage ? run.failStage - run.fromStage : Infinity;
    if (k > failK) return { no: s.no, status: '대기' };
    if (k === failK && idx > k) {
      finished = true;
      return { no: s.no, status: '실패', error: run.failReason, finishedAt: new Date(run.startedAt + (k + 1) * run.stageMs).toISOString() };
    }
    if (k < idx) return { no: s.no, status: '완료', finishedAt: new Date(run.startedAt + (k + 1) * run.stageMs).toISOString() };
    if (k === idx) return { no: s.no, status: '진행 중' };
    return { no: s.no, status: '대기' };
  });
  if (idx > lastStage - run.fromStage) finished = true;
  return { stages, finished, running: !finished };
}

/** 진행 중인 입찰이 있을 때만 주기적으로 다시 그린다. 값은 항상 현재 시각 */
export function useClock(active: boolean, ms = 400): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    setTick((x) => x + 1);
    const t = setInterval(() => setTick((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return Date.now();
}

export const stageDone = (stages: StageState[], no: number) => stages.find((s) => s.no === no)?.status === '완료';
export const stageStatus = (stages: StageState[], no: number) => stages.find((s) => s.no === no)?.status ?? '대기';

export type GateState = '대기' | '판단 필요' | '결정됨';
export function latestDecision(decisions: Decision[], gate: Gate): Decision | undefined {
  const list = decisions.filter((d) => d.gate === gate);
  return list[list.length - 1];
}
export function gateStates(stages: StageState[], decisions: Decision[]): Record<Gate, GateState> {
  const out = {} as Record<Gate, GateState>;
  for (const g of GATES) {
    if (latestDecision(decisions, g.gate)) out[g.gate] = '결정됨';
    else out[g.gate] = stageDone(stages, g.stage) ? '판단 필요' : '대기';
  }
  return out;
}

/** 현재 단계: 진행 중 > 실패 > 마지막 완료 */
export function currentStage(stages: StageState[]): { no: number; status: string } {
  const running = stages.find((s) => s.status === '진행 중');
  if (running) return { no: running.no, status: '진행 중' };
  const failed = stages.find((s) => s.status === '실패');
  if (failed) return { no: failed.no, status: '실패' };
  const done = stages.filter((s) => s.status === '완료');
  if (done.length) return { no: done[done.length - 1].no, status: '완료' };
  return { no: 0, status: '대기' };
}
