/**
 * 데이터 접근 계층 — 화면이 데이터를 가져오는 유일한 곳 (PRD 2.2 "교체 지점은 한 곳")
 *
 * A단계: 예시 데이터 저장소(mockStore)를 쓴다.
 * C단계: 이 파일의 구현만 백엔드 호출로 바꾼다. 화면은 아래 훅·함수의 모양에만 의존한다.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Bid, BidData, Profile, Resource, StageState } from '../types';
import { mockActions, useMockStore, commitFinishedRuns } from './mockStore';
import type { Scenario } from './mockStore';
import { emptyBidData } from './seed';
import { deriveStages, useClock } from './pipeline';
import { buildFile, download } from './exporters';
import type { Deliverable } from '../types';
import {
  backendActions,
  useBidListRemote,
  useBidRemote,
  useCardsRemote,
  usePollerRemote,
  useProfileRemote,
  useRewritingRemote,
  useSessionRemote,
} from './backend';

export type { Scenario };

/**
 * 데이터 출처 — 설정 하나로 바꾼다 (INT-01).
 *   예시 데이터: npm run dev            (기본)
 *   실제 서버:   npm run dev:backend    (VITE_DATA_SOURCE=backend, /api는 server로 넘긴다)
 * 'backend'이면 "예시 데이터" 표시와 시나리오 패널이 사라진다.
 */
export const DATA_SOURCE: 'sample' | 'backend' = import.meta.env.VITE_DATA_SOURCE === 'backend' ? 'backend' : 'sample';
const BACKEND = DATA_SOURCE === 'backend';

/* 첫 불러오기 흉내 (로딩 상태 확인용, 한 번만) */
const BOOT = Date.now();
const BOOT_MS = 350;
function useBooted(): boolean {
  const [ok, setOk] = useState(() => Date.now() - BOOT >= BOOT_MS);
  useEffect(() => {
    if (ok) return;
    const t = setTimeout(() => setOk(true), BOOT_MS - (Date.now() - BOOT));
    return () => clearTimeout(t);
  }, [ok]);
  return ok;
}
function useRetry(): [number, () => void] {
  const [n, setN] = useState(0);
  return [n, () => setN((x) => x + 1)];
}

export interface BidView {
  bid: Bid;
  data: BidData;
  stages: StageState[];
  running: boolean;
}

function useBidViews(): BidView[] {
  const bids = useMockStore((s) => s.bids);
  const data = useMockStore((s) => s.data);
  const empty = useMockStore((s) => s.scenario.empty);
  const anyRunning = bids.some((b) => b.run);
  const now = useClock(anyRunning);
  return useMemo(
    () =>
      bids.map((bid) => {
        const r = deriveStages(bid, now);
        return { bid, data: empty ? emptyBidData() : (data[bid.id] ?? emptyBidData()), stages: empty ? bid.stages.map((s) => ({ no: s.no, status: '대기' as const })) : r.stages, running: r.running };
      }),
    [bids, data, empty, now],
  );
}

function useBidListSample(): Resource<BidView[]> {
  const booted = useBooted();
  const [, retry] = useRetry();
  const err = useMockStore((s) => s.scenario.loadError);
  const empty = useMockStore((s) => s.scenario.empty);
  const views = useBidViews();
  if (!booted) return { status: 'loading' };
  if (err) return { status: 'error', error: '입찰 목록을 불러오지 못했습니다. (예시 시나리오: 불러오기 오류)', retry };
  return { status: 'ready', data: empty ? [] : views };
}

function useBidSample(bidId: string | undefined): Resource<BidView | null> {
  const booted = useBooted();
  const [, retry] = useRetry();
  const err = useMockStore((s) => s.scenario.loadError);
  const views = useBidViews();
  if (!booted) return { status: 'loading' };
  if (err) return { status: 'error', error: '입찰 데이터를 불러오지 못했습니다. (예시 시나리오: 불러오기 오류)', retry };
  return { status: 'ready', data: views.find((v) => v.bid.id === bidId) ?? null };
}

function useProfileSample(): Resource<Profile> {
  const booted = useBooted();
  const [, retry] = useRetry();
  const err = useMockStore((s) => s.scenario.loadError);
  const empty = useMockStore((s) => s.scenario.empty);
  const profile = useMockStore((s) => s.profile);
  if (!booted) return { status: 'loading' };
  if (err) return { status: 'error', error: '사업영역 프로필을 불러오지 못했습니다. (예시 시나리오: 불러오기 오류)', retry };
  return { status: 'ready', data: empty ? { areas: [], cards: [] } : profile };
}

/** 프로필 카드는 입찰 화면에서도 쓴다 (로딩 상태 없이 즉시) */
function useCardsSample() {
  const empty = useMockStore((s) => s.scenario.empty);
  const cards = useMockStore((s) => s.profile.cards);
  return empty ? [] : cards;
}

function useSessionSample() {
  const worker = useMockStore((s) => s.worker);
  const scenario = useMockStore((s) => s.scenario);
  return { worker, scenario };
}

function useRewritingSample(bidId: string, pageId: string) {
  return useMockStore((s) => s.rewriting.includes(`${bidId}/${pageId}`));
}

/** 진행이 끝난 실행을 확정하는 전역 감시자 */
function usePipelineCommitterSample() {
  const anyRunning = useMockStore((s) => s.bids.some((b) => b.run));
  const now = useClock(anyRunning, 500);
  useEffect(() => {
    if (anyRunning) commitFinishedRuns((b) => deriveStages(b, now));
  }, [anyRunning, now]);
}

/* ───────── 화면이 쓰는 훅: 설정에 따라 예시 또는 서버 ───────── */
export const useBidList: () => Resource<BidView[]> = BACKEND ? useBidListRemote : useBidListSample;
export const useBid: (bidId: string | undefined) => Resource<BidView | null> = BACKEND ? useBidRemote : useBidSample;
export const useProfile: () => Resource<Profile> = BACKEND ? useProfileRemote : useProfileSample;
export const useCards = BACKEND ? useCardsRemote : useCardsSample;
export const useSession = BACKEND ? useSessionRemote : useSessionSample;
export const useRewriting = BACKEND ? useRewritingRemote : useRewritingSample;
/** 진행 감시: 예시는 끝난 실행을 확정하고, 서버는 진행 중인 입찰을 주기적으로 다시 읽는다 */
export const usePipelineCommitter = BACKEND ? usePollerRemote : usePipelineCommitterSample;

/**
 * 쓰기 동작. 화면은 결과가 필요하면 await 한다(예시는 즉시, 서버는 응답 뒤).
 * 예시 쪽도 같은 모양(Promise)으로 감싼다.
 */
type Actions = typeof backendActions;
const sampleActions: Actions = {
  ...(Object.fromEntries(Object.entries(mockActions).map(([k, f]) => [k, async (...a: unknown[]) => (f as (...x: unknown[]) => unknown)(...a)])) as unknown as Actions),
  async rewriteAffected() {
    return [];
  },
  async downloadDeliverable(bidId: string, d: Deliverable) {
    // 예시: 화면에 있는 데이터로 예시 파일을 만든다
    const s = useMockStore.getState();
    const bid = s.bids.find((b) => b.id === bidId)!;
    const f = buildFile(d.kind, bid, s.data[bidId], s.profile.cards, d.flags);
    download(f.name, f.content, f.mime);
  },
};
export const api: Actions = BACKEND ? backendActions : sampleActions;
