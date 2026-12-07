/**
 * C단계: 실제 백엔드(server/)에 붙는 데이터 접근 구현 (INT-01).
 *
 * 화면은 api.ts의 훅·함수 모양만 본다. 이 파일은 그 모양을 서버 호출로 채운다.
 *  - 서버에서 받은 데이터를 클라이언트 저장소에 담아 두고, 쓰기 동작 뒤에는 해당 입찰·프로필을 다시 읽는다.
 *  - 진행 중인 입찰이 있으면 2초마다 상태를 다시 읽는다.
 *  - 쓰기 실패는 알림으로 보여 주고 화면 상태는 서버 값으로 되돌린다.
 *  - 작업자 이름(누가)만 이 브라우저에 저장한다. 데이터는 전부 서버에 있다.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  Bid,
  BidData,
  CardStatus,
  CheckStatus,
  Commitment,
  Deliverable,
  EvidenceDecision,
  Gate,
  HumanInput,
  Paragraph,
  Profile,
  ProfileCard,
  Resource,
  SourceFile,
  StageState,
  WeaknessDecision,
  WinTheme,
} from '../types';
import { toast } from '../components/ui';
import { emptyBidData } from './seed';
import type { Scenario } from './mockStore';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
const POLL_MS = 2000;

export interface RemoteBidView {
  bid: Bid;
  data: BidData;
  stages: StageState[];
  running: boolean;
}

type Load = 'idle' | 'loading' | 'ready' | 'error';
interface RemoteState {
  worker: string;
  bidIds: string[];
  views: Record<string, RemoteBidView>;
  listLoad: Load;
  listError: string | null;
  bidLoad: Record<string, Load>;
  bidError: Record<string, string>;
  profile: Profile | null;
  profileLoad: Load;
  profileError: string | null;
  rewriting: string[];
}

const useRemote = create<RemoteState>()(
  persist(
    (): RemoteState => ({
      worker: '제안 담당자',
      bidIds: [],
      views: {},
      listLoad: 'idle',
      listError: null,
      bidLoad: {},
      bidError: {},
      profile: null,
      profileLoad: 'idle',
      profileError: null,
      rewriting: [],
    }),
    // 데이터는 서버에 있다. 이 브라우저에는 작업자 이름만 남긴다.
    { name: 'jm-proposal-backend-v1', partialize: (s) => ({ worker: s.worker }) },
  ),
);
const set = useRemote.setState;
const get = useRemote.getState;

/* ───────── 요청 ───────── */
class ApiError extends Error {}
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(BASE + url, {
      method,
      headers: body !== undefined && !(body instanceof FormData) ? { 'content-type': 'application/json' } : undefined,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('서버에 연결할 수 없습니다. 서버가 켜져 있는지 확인하세요.');
  }
  const text = await r.text();
  const json = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
  if (!r.ok) {
    if (json?.error) throw new ApiError(json.error as string);
    // 화면 서버(프록시)가 백엔드에 닿지 못한 경우
    if ([502, 503, 504].includes(r.status)) throw new ApiError('서버에 연결할 수 없습니다. 서버가 켜져 있는지 확인한 뒤 다시 시도하세요.');
    throw new ApiError(`요청 실패 (${r.status})`);
  }
  return json as T;
}
const GET = <T,>(u: string) => call<T>('GET', u);
const send = <T,>(m: string, u: string, b?: unknown) => call<T>(m, u, b ?? {});

/** 쓰기 동작 공통: 실패하면 알리고 서버 값으로 되돌린다 */
async function act<T>(what: string, fn: () => Promise<T>, refresh: () => Promise<unknown>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    toast(`${what} 실패 — ${(e as Error).message}`);
    throw e;
  } finally {
    await refresh().catch(() => undefined);
  }
}

/* ───────── 읽기 ───────── */
function toView(bid: Bid, data: BidData, running: boolean): RemoteBidView {
  return { bid, data: { ...emptyBidData(), ...data }, stages: bid.stages, running };
}

async function loadBid(id: string) {
  set((s) => ({ bidLoad: { ...s.bidLoad, [id]: s.views[id] ? s.bidLoad[id] : 'loading' } }));
  try {
    const r = await GET<{ bid: Bid; data: BidData; running: boolean }>(`/api/bids/${id}`);
    set((s) => ({
      views: { ...s.views, [id]: toView(r.bid, r.data, r.running) },
      bidIds: s.bidIds.includes(id) ? s.bidIds : [...s.bidIds, id],
      bidLoad: { ...s.bidLoad, [id]: 'ready' },
    }));
  } catch (e) {
    set((s) => ({ bidLoad: { ...s.bidLoad, [id]: 'error' }, bidError: { ...s.bidError, [id]: (e as Error).message } }));
  }
}

async function loadList() {
  set((s) => ({ listLoad: s.listLoad === 'ready' ? 'ready' : 'loading' }));
  try {
    const list = await GET<Bid[]>('/api/bids');
    await Promise.all(list.map((b) => loadBid(b.id)));
    set({ bidIds: list.map((b) => b.id), listLoad: 'ready', listError: null });
  } catch (e) {
    set({ listLoad: 'error', listError: (e as Error).message });
  }
}

async function loadProfile() {
  set((s) => ({ profileLoad: s.profile ? 'ready' : 'loading' }));
  try {
    const p = await GET<Profile>('/api/profile');
    set({ profile: p, profileLoad: 'ready', profileError: null });
  } catch (e) {
    set({ profileLoad: 'error', profileError: (e as Error).message });
  }
}

/* 처음 한 번만 불러온다 (훅이 여러 곳에서 불려도) */
let listStarted = false;
let profileStarted = false;
const ensureList = () => {
  if (!listStarted) {
    listStarted = true;
    void loadList();
  }
};
const ensureProfile = () => {
  if (!profileStarted) {
    profileStarted = true;
    void loadProfile();
  }
};
const ensureBid = (id: string) => {
  if (!get().bidLoad[id]) void loadBid(id);
};

/* ───────── 훅 (api.ts와 같은 모양) ───────── */
export function useBidListRemote(): Resource<RemoteBidView[]> {
  useEffect(ensureList, []);
  const s = useRemote((x) => x);
  if (s.listLoad === 'error') return { status: 'error', error: `입찰 목록을 불러오지 못했습니다. ${s.listError ?? ''}`, retry: () => void loadList() };
  if (s.listLoad !== 'ready') return { status: 'loading' };
  return { status: 'ready', data: s.bidIds.map((id) => s.views[id]).filter(Boolean) };
}

export function useBidRemote(bidId: string | undefined): Resource<RemoteBidView | null> {
  useEffect(() => {
    if (bidId) ensureBid(bidId);
  }, [bidId]);
  const view = useRemote((x) => (bidId ? x.views[bidId] : undefined));
  const load = useRemote((x) => (bidId ? x.bidLoad[bidId] : undefined));
  const err = useRemote((x) => (bidId ? x.bidError[bidId] : undefined));
  if (!bidId) return { status: 'ready', data: null };
  if (view) return { status: 'ready', data: view };
  if (load === 'error') {
    // 없는 입찰이면 "찾을 수 없음" 화면으로
    if (err?.includes('없')) return { status: 'ready', data: null };
    return { status: 'error', error: `입찰 데이터를 불러오지 못했습니다. ${err ?? ''}`, retry: () => void loadBid(bidId) };
  }
  return { status: 'loading' };
}

export function useProfileRemote(): Resource<Profile> {
  useEffect(ensureProfile, []);
  const p = useRemote((x) => x.profile);
  const load = useRemote((x) => x.profileLoad);
  const err = useRemote((x) => x.profileError);
  if (load === 'error' && !p) return { status: 'error', error: `사업영역 프로필을 불러오지 못했습니다. ${err ?? ''}`, retry: () => void loadProfile() };
  if (!p) return { status: 'loading' };
  return { status: 'ready', data: p };
}

const NO_CARDS: ProfileCard[] = [];
export function useCardsRemote(): ProfileCard[] {
  useEffect(ensureProfile, []);
  return useRemote((x) => x.profile?.cards ?? NO_CARDS);
}

const NO_SCENARIO: Scenario = { empty: false, loadError: false, failStage4: false, overLimit: false };
export function useSessionRemote() {
  const worker = useRemote((x) => x.worker);
  return { worker, scenario: NO_SCENARIO };
}

export function useRewritingRemote(bidId: string, pageId: string) {
  return useRemote((x) => x.rewriting.includes(`${bidId}/${pageId}`));
}

/** 진행 중인 입찰의 상태를 주기적으로 다시 읽는다 (App 전역) */
export function usePollerRemote() {
  const runningIds = useRemote((x) => Object.values(x.views).filter((v) => v.running || v.stages.some((s) => s.status === '진행 중')).map((v) => v.bid.id).join(','));
  useEffect(() => {
    if (!runningIds) return;
    const ids = runningIds.split(',');
    const t = setInterval(() => {
      for (const id of ids) void loadBid(id);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [runningIds]);
}

/* ───────── 쓰기 (mockActions와 같은 이름·인자) ───────── */
const who = () => get().worker;
const reBid = (id: string) => () => loadBid(id);
const reProfile = () => loadProfile();
const reAll = (id: string) => () => Promise.all([loadBid(id), loadProfile()]);

/** 파일 고르기 창을 열고 고른 파일을 돌려준다 (사용자 클릭 안에서 불러야 열린다) */
function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

async function saveBlob(name: string, url: string) {
  const r = await fetch(BASE + url);
  if (!r.ok) throw new ApiError(`내려받기 실패 (${r.status})`);
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const backendActions = {
  /* ───── 공통 ───── */
  setWorker: (worker: string) => set({ worker }),
  /** 시나리오 토글은 예시 데이터 전용 */
  setScenario(_patch: Partial<Scenario>) {},
  resetAll() {},

  /* ───── 입찰 (FE-01) ───── */
  async createBid(name: string, client: string, deadline: string): Promise<string> {
    const b = await act('입찰 만들기', () => send<Bid>('POST', '/api/bids', { name, client, deadline }), async () => undefined);
    await loadBid(b.id);
    return b.id;
  },

  /* ───── 자료 등록 (FE-02) ───── */
  async addSource(bidId: string, f: Omit<SourceFile, 'id' | 'registeredAt'>, file?: File) {
    if (!file) {
      toast('파일 내용이 없어 등록하지 못했습니다');
      return;
    }
    const fd = new FormData();
    fd.append('file', file, f.fileName);
    fd.append('kind', f.kind);
    fd.append('category', f.category);
    const s = await act(`"${f.fileName}" 등록`, () => send<SourceFile>('POST', `/api/bids/${bidId}/sources`, fd), reBid(bidId));
    const notes: string[] = [];
    if (s.extraction?.failed.length) notes.push(s.extraction.totalPages ? `${s.extraction.totalPages}쪽 중 ${s.extraction.extractedPages}쪽 추출, ${s.extraction.failed.length}건 미추출` : '내용을 추출하지 못했습니다 — 삭제 후 다시 올려 주세요');
    if (s.warnings?.length) notes.push(`참고: ${s.warnings.join(' / ')}`);
    toast(`"${s.fileName}" 등록됨${notes.length ? ` — ${notes.join(' / ')}` : ''}`);
  },
  removeSource(bidId: string, sourceId: string) {
    return act('자료 삭제', () => send('DELETE', `/api/bids/${bidId}/sources/${sourceId}`), reBid(bidId));
  },
  setHumanInput(bidId: string, field: HumanInput['field'], content: string) {
    // 입력 중 화면이 바로 반영되도록 먼저 고치고, 서버에는 잠시 뒤 한 번 보낸다
    set((s) => {
      const v = s.views[bidId];
      if (!v) return s;
      const humanInputs = [...v.data.humanInputs.filter((h) => h.field !== field), { field, content, author: who(), writtenAt: new Date().toISOString() }];
      return { views: { ...s.views, [bidId]: { ...v, data: { ...v.data, humanInputs } } } };
    });
    const key = `${bidId}/${field}`;
    clearTimeout(inputTimers.get(key));
    inputTimers.set(
      key,
      setTimeout(() => void act('사람의 입력 저장', () => send('PUT', `/api/bids/${bidId}/human-inputs`, { field, content, author: who() }), async () => undefined).catch(() => reBid(bidId)()), 600),
    );
  },

  /* ───── 진행 (FE-03) ───── */
  async startRun(bidId: string, fromStage = 1) {
    await act('실행 시작', () => send('POST', `/api/bids/${bidId}/run`, { fromStage }), reBid(bidId));
  },

  /* ───── 판단 (G1~G5) ───── */
  decide(bidId: string, gate: Gate, what: string, why: string, openIssues?: string[]) {
    return act(`${gate} 기록`, () => send('POST', `/api/bids/${bidId}/decisions`, { gate, what, why, openIssues, who: who() }), reBid(bidId));
  },
  setEvidenceDecisions(bidId: string, cardIds: string[], decision: EvidenceDecision, why: string) {
    return act('근거 판단 기록', () => send('POST', `/api/bids/${bidId}/evidence-decisions`, { cardIds, decision, why, who: who() }), reBid(bidId));
  },
  async selectStrategy(bidId: string, strategyId: string, why: string) {
    const r = await act('전략 선택', () => send<{ affectedPages: string[] }>('POST', `/api/bids/${bidId}/strategy`, { strategyId, why, who: who() }), reBid(bidId));
    if (r.affectedPages.length) toast(`영향을 받는 ${r.affectedPages.length}쪽에 "다시 작성 필요"를 표시했습니다`);
  },

  /* ───── 핵심 메시지 (FE-08) ───── */
  updateTheme(bidId: string, themeId: string, patch: Partial<WinTheme>) {
    return act('핵심 메시지 저장', () => send('PATCH', `/api/bids/${bidId}/themes/${themeId}`, patch), reBid(bidId));
  },

  /* ───── 페이지 편집 (FE-09) ───── */
  savePage(bidId: string, pageId: string, next: { headline?: string; body?: Paragraph[] }, reason = '직접 수정') {
    return act('페이지 저장', () => send('PUT', `/api/bids/${bidId}/pages/${pageId}`, { ...next, reason }), reBid(bidId));
  },
  revertPage(bidId: string, pageId: string) {
    return act('되돌리기', () => send('POST', `/api/bids/${bidId}/pages/${pageId}/revert`), reBid(bidId));
  },
  async requestRewrite(bidId: string, pageId: string, instruction: string) {
    const key = `${bidId}/${pageId}`;
    set((s) => ({ rewriting: [...s.rewriting, key] }));
    try {
      await act('다시 쓰기', () => send('POST', `/api/bids/${bidId}/pages/${pageId}/rewrite`, { instruction }), reBid(bidId));
      toast(`${pageId}를 다시 썼습니다 — 직전 판은 이력에 남아 있습니다`);
    } finally {
      set((s) => ({ rewriting: s.rewriting.filter((k) => k !== key) }));
    }
  },
  /** 전략 변경으로 "다시 작성 필요"가 된 페이지만 새 전략으로 다시 쓴다 (BE-07) */
  async rewriteAffected(bidId: string) {
    const r = await act('영향 페이지 다시 쓰기', () => send<{ rewritten: string[] }>('POST', `/api/bids/${bidId}/pages/rewrite-affected`), reBid(bidId));
    return r.rewritten;
  },

  /* ───── 모의 평가·보강 (FE-10) ───── */
  decideWeakness(bidId: string, weaknessId: string, decision: WeaknessDecision, reason: string, modifiedDirection?: string) {
    return act('약점 판단', () => send('POST', `/api/bids/${bidId}/weaknesses/${weaknessId}/decision`, { decision, reason, modifiedDirection, who: who() }), reBid(bidId));
  },
  async reevaluate(bidId: string): Promise<number> {
    toast('채택한 약점을 반영해 다시 쓰고 재평가합니다 — 몇 분 걸릴 수 있습니다');
    const r = await act('반영 후 재평가', () => send<{ round: number }>('POST', `/api/bids/${bidId}/reevaluate`), reBid(bidId));
    return r.round;
  },
  setCommitmentStatus(bidId: string, id: string, status: Commitment['status']) {
    return act('약속 상태 저장', () => send('PATCH', `/api/bids/${bidId}/commitments/${id}`, { status }), reBid(bidId));
  },

  /* ───── 출력 (FE-11) ───── */
  async regenerateDeliverables(bidId: string, _flags: Deliverable['flags']) {
    // 표시(후보본·추천안 기준)는 서버가 결정 기록에서 다시 계산한다
    await act('다시 출력', () => send('POST', `/api/bids/${bidId}/deliverables`), reBid(bidId));
  },
  /** 서버가 만든 실제 파일(6_out)을 내려받는다 */
  async downloadDeliverable(bidId: string, d: Deliverable) {
    try {
      for (const f of d.files) await saveBlob(f, `/api/bids/${bidId}/files/${encodeURIComponent(f)}`);
    } catch (e) {
      toast(`내려받기 실패 — ${(e as Error).message}`);
    }
  },

  /* ───── 확인 필요 (FE-12) ───── */
  resolveCheck(bidId: string, checkId: string, status: CheckStatus, value?: string) {
    return act('확인 필요 처리', () => send('PATCH', `/api/bids/${bidId}/checks/${checkId}`, { status, value, who: who() }), reBid(bidId));
  },

  /* ───── 프로필 (FE-14) ───── */
  async createCard(card: Omit<ProfileCard, 'id' | 'history'>): Promise<string> {
    const c = await act('카드 만들기', () => send<ProfileCard>('POST', '/api/profile/cards', { ...card, by: who() }), reProfile);
    return c.id;
  },
  updateCard(id: string, patch: Partial<ProfileCard>) {
    return act('카드 저장', () => send('PATCH', `/api/profile/cards/${id}`, { ...patch, by: who() }), reProfile);
  },
  changeCardStatus(id: string, to: CardStatus, evidence?: { kind: string; location: string; by: string }, note?: string) {
    return act('카드 상태 변경', () => send('POST', `/api/profile/cards/${id}/status`, { to, by: evidence?.by || who(), evidence, note }), async () => {
      await loadProfile();
      // 카드 상태는 입찰 화면의 판정에도 쓰인다
      await Promise.all(get().bidIds.map((b) => loadBid(b)));
    });
  },
  /** 문서를 골라 카드 후보를 뽑는다. 새 카드는 전부 "미확인" */
  async extractCandidates(): Promise<string[]> {
    const file = await pickFile('.pdf,.docx,.pptx,.txt');
    if (!file) return [];
    toast(`"${file.name}"에서 카드 후보를 뽑고 있습니다 — 몇 분 걸릴 수 있습니다`);
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('by', who());
    const r = await act('카드 후보 추출', () => send<{ cards: ProfileCard[] }>('POST', '/api/profile/extract', fd), reProfile);
    return r.cards.map((c) => c.id);
  },
};

const inputTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** 어디서든 서버 데이터를 다시 읽게 할 때 */
export const refreshAll = (bidId: string) => reAll(bidId)();
