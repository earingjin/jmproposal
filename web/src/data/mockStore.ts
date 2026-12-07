import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  Bid,
  BidData,
  CardStatus,
  CheckStatus,
  Commitment,
  Decision,
  Deliverable,
  DraftPage,
  EvidenceDecision,
  Gate,
  HumanInput,
  MockEvalResult,
  Paragraph,
  Profile,
  ProfileCard,
  SourceFile,
  StageState,
  WeaknessDecision,
  WinTheme,
} from '../types';
import { STAGES } from '../types';
import { emptyBidData, seedBids, seedData, seedProfile, waitingStages } from './seed';
import { overLimitPages } from './seed/tourism';
import { GRADES, nowIso, versionLabel } from './derive';

/**
 * A단계 예시 데이터 저장소. 브라우저 localStorage에 보관한다.
 * 화면은 이 파일을 직접 쓰지 않고 src/data/api.ts(데이터 접근 계층)를 통해서만 쓴다.
 */

export interface Scenario {
  empty: boolean; // 예시 데이터 비우기 (FE-00)
  loadError: boolean; // 불러오기 오류 (FE-00)
  failStage4: boolean; // ④ 실패 시나리오 (FE-03)
  overLimit: boolean; // 분량 초과 (FE-09)
}

interface State {
  bids: Bid[];
  data: Record<string, BidData>;
  profile: Profile;
  scenario: Scenario;
  worker: string;
  rewriting: string[]; // "bidId/pageId" — 다시 쓰기 진행 중
}

const STAGE_MS = 2500;
const initial = (): State => ({
  bids: seedBids(),
  data: seedData(),
  profile: seedProfile(),
  scenario: { empty: false, loadError: false, failStage4: false, overLimit: false },
  worker: '제안 담당자',
  rewriting: [],
});

let seq = Date.now() % 100000;
const uid = (p: string) => `${p}-${(seq++).toString(36)}`;

export const useMockStore = create<State>()(
  persist(() => initial(), {
    name: 'jm-proposal-sample-v1',
    partialize: (s) => ({ ...s, rewriting: [] }),
  }),
);

const set = useMockStore.setState;
const get = useMockStore.getState;

function patchBid(bidId: string, fn: (b: Bid) => Bid) {
  set((s) => ({ bids: s.bids.map((b) => (b.id === bidId ? fn(b) : b)) }));
}
function patchData(bidId: string, fn: (d: BidData) => BidData) {
  set((s) => ({ data: { ...s.data, [bidId]: fn(s.data[bidId] ?? emptyBidData()) } }));
}
const bumpDraft = (bidId: string) => patchBid(bidId, (b) => ({ ...b, draftVersion: b.draftVersion + 1 }));
const bidOf = (bidId: string) => get().bids.find((b) => b.id === bidId)!;

function pushDecision(bidId: string, gate: Gate, what: string, why: string, openIssues?: string[]) {
  const d: Decision = { id: uid('D'), gate, who: get().worker, at: nowIso(), version: versionLabel(bidOf(bidId)), what, why, openIssues };
  patchData(bidId, (x) => ({ ...x, decisions: [...x.decisions, d] }));
}

function savePageInternal(bidId: string, pageId: string, next: { headline?: string; body?: Paragraph[] }, reason: string, extra?: Partial<DraftPage>) {
  patchData(bidId, (d) => ({
    ...d,
    pages: (d.pages ?? []).map((p) =>
      p.id !== pageId
        ? p
        : {
            ...p,
            ...extra,
            history: [...p.history, { version: p.version, headline: p.headline, body: p.body, updatedAt: p.updatedAt, reason }],
            headline: next.headline ?? p.headline,
            body: next.body ?? p.body,
            version: p.version + 1,
            updatedAt: nowIso(),
          },
    ),
  }));
  bumpDraft(bidId);
}

export const mockActions = {
  /* ───── 공통 ───── */
  setWorker: (worker: string) => set({ worker }),
  setScenario(patch: Partial<Scenario>) {
    set((s) => ({ scenario: { ...s.scenario, ...patch } }));
    if (patch.overLimit !== undefined) {
      for (const b of get().bids) {
        const d = get().data[b.id];
        if (!d?.pages) continue;
        patchData(b.id, (x) => ({
          ...x,
          pages: patch.overLimit ? [...x.pages!.filter((p) => !p.scenarioExtra), ...overLimitPages()] : x.pages!.filter((p) => !p.scenarioExtra),
        }));
      }
    }
  },
  resetAll: () => set(initial()),

  /* ───── 입찰 (FE-01) ───── */
  createBid(name: string, client: string, deadline: string): string {
    const id = uid('bid');
    const bid: Bid = { id, name, client: client || null, deadline: deadline || null, createdAt: nowIso(), stages: waitingStages(), run: null, runCount: 0, draftVersion: 0, isSample: false };
    set((s) => ({ bids: [...s.bids, bid], data: { ...s.data, [id]: emptyBidData() } }));
    return id;
  },

  /* ───── 자료 등록 (FE-02) ───── */
  addSource(bidId: string, f: Omit<SourceFile, 'id' | 'registeredAt'>) {
    patchData(bidId, (d) => ({ ...d, sources: [...d.sources, { ...f, id: uid('SRC'), registeredAt: nowIso() }] }));
  },
  removeSource(bidId: string, sourceId: string) {
    patchData(bidId, (d) => ({ ...d, sources: d.sources.filter((s) => s.id !== sourceId) }));
  },
  setHumanInput(bidId: string, field: HumanInput['field'], content: string) {
    patchData(bidId, (d) => ({
      ...d,
      humanInputs: [...d.humanInputs.filter((h) => h.field !== field), { field, content, author: get().worker, writtenAt: nowIso() }],
    }));
  },

  /* ───── 진행 (FE-03) ───── */
  startRun(bidId: string, fromStage = 1) {
    const fail = get().scenario.failStage4 && fromStage <= 4;
    patchBid(bidId, (b) => ({
      ...b,
      runCount: fromStage === 1 ? b.runCount + 1 : b.runCount,
      stages: b.stages.map((s) => (s.no >= fromStage ? { no: s.no, status: '대기' } : s)),
      run: {
        runNo: b.runCount + 1,
        fromStage,
        startedAt: Date.now(),
        stageMs: STAGE_MS,
        failStage: fail ? 4 : undefined,
        failReason: fail ? '(예시 실패) 전략 생성에 필요한 2_fit/strengths.json을 읽지 못했습니다. ①~③의 결과는 보존되어 있습니다.' : undefined,
      },
    }));
    if (fail) set((s) => ({ scenario: { ...s.scenario, failStage4: false } }));
  },
  finalizeRun(bidId: string, stages: StageState[]) {
    patchBid(bidId, (b) => ({ ...b, stages, run: null, draftVersion: stages.find((s) => s.no === 5)?.status === '완료' && b.draftVersion === 0 ? 1 : b.draftVersion }));
  },

  /* ───── 판단 (G1~G5) ───── */
  decide(bidId: string, gate: Gate, what: string, why: string, openIssues?: string[]) {
    pushDecision(bidId, gate, what, why, openIssues);
  },
  setEvidenceDecisions(bidId: string, cardIds: string[], decision: EvidenceDecision, why: string) {
    patchData(bidId, (d) => ({ ...d, evidenceDecisions: { ...d.evidenceDecisions, ...Object.fromEntries(cardIds.map((c) => [c, decision])) } }));
    pushDecision(bidId, 'G2', `${cardIds.join(', ')} → ${decision}`, why);
  },
  selectStrategy(bidId: string, strategyId: string, why: string) {
    const d = get().data[bidId];
    const prev = d.selectedStrategyId ?? d.draftBasisStrategyId;
    const st = (id: string | null) => d.strategies?.find((s) => s.id === id);
    const prevName = d.selectedStrategyId ? st(d.selectedStrategyId)?.name : `(미선택 — 추천안 ${st(d.draftBasisStrategyId)?.name ?? ''})`;
    const next = st(strategyId)!;
    const affectedEvals = new Set([...(st(d.draftBasisStrategyId)?.targetEvalIds ?? []), ...next.targetEvalIds]);
    patchData(bidId, (x) => ({
      ...x,
      selectedStrategyId: strategyId,
      pages: (x.pages ?? []).map((p) => {
        if (strategyId === x.draftBasisStrategyId) return p.needsRewrite?.startsWith('전략 변경') ? { ...p, needsRewrite: undefined } : p;
        if (p.kind === '조견표' || !p.evalId || !affectedEvals.has(p.evalId)) return p;
        return { ...p, needsRewrite: `전략 변경(${st(x.draftBasisStrategyId)?.name} → ${next.name})` };
      }),
    }));
    pushDecision(bidId, 'G3', `${prevName ?? prev} → ${next.name}`, why);
  },

  /* ───── 핵심 메시지 (FE-08) ───── */
  updateTheme(bidId: string, themeId: string, patch: Partial<WinTheme>) {
    patchData(bidId, (d) => ({ ...d, themes: (d.themes ?? []).map((t) => (t.id === themeId ? { ...t, ...patch } : t)) }));
  },

  /* ───── 페이지 편집 (FE-09) ───── */
  savePage(bidId: string, pageId: string, next: { headline?: string; body?: Paragraph[] }, reason = '직접 수정') {
    savePageInternal(bidId, pageId, next, reason);
  },
  revertPage(bidId: string, pageId: string) {
    const p = get().data[bidId].pages?.find((x) => x.id === pageId);
    const last = p?.history[p.history.length - 1];
    if (!p || !last) return;
    savePageInternal(bidId, pageId, { headline: last.headline, body: last.body }, `판 ${last.version}으로 되돌림`);
  },
  requestRewrite(bidId: string, pageId: string, instruction: string) {
    const key = `${bidId}/${pageId}`;
    set((s) => ({ rewriting: [...s.rewriting, key] }));
    patchData(bidId, (d) => ({ ...d, notes: [...d.notes, { id: uid('N'), pageId, kind: '작성 지시', content: instruction, createdAt: nowIso() }] }));
    setTimeout(() => {
      const p = get().data[bidId]?.pages?.find((x) => x.id === pageId);
      if (p) {
        const base: Paragraph[] = p.body.length
          ? p.body
          : [{ id: `${pageId}-1`, text: `${p.headline}의 목표와 추진 방법을 단계별로 제시하겠습니다.`, cardIds: [], checkIds: [] }];
        const body: Paragraph[] = [
          ...base,
          { id: uid(pageId), text: '실행 방법을 담당자·일정·산출물 기준으로 구체화하고, 성과는 월별 지표로 보고하겠습니다.', cardIds: [], checkIds: [] },
        ];
        savePageInternal(bidId, pageId, { body }, `수정 지시 반영(예시): ${instruction}`, { needsRewrite: undefined });
      }
      set((s) => ({ rewriting: s.rewriting.filter((k) => k !== key) }));
    }, 1500);
  },

  /* ───── 모의 평가·보강 (FE-10) ───── */
  decideWeakness(bidId: string, weaknessId: string, decision: WeaknessDecision, reason: string, modifiedDirection?: string) {
    patchData(bidId, (d) => ({
      ...d,
      weaknesses: d.weaknesses.map((w) => (w.id === weaknessId ? { ...w, decision, reason, modifiedDirection, decidedBy: get().worker, decidedAt: nowIso() } : w)),
    }));
  },
  reevaluate(bidId: string): number {
    const d = get().data[bidId];
    const rounds = [...new Set((d.mockEval ?? []).map((r) => r.round))];
    const last = Math.max(...rounds);
    const round = last + 1;
    const toApply = d.weaknesses.filter((w) => (w.decision === '채택' || w.decision === '수정') && !w.appliedInRound);
    // 채택된 약점만 본문에 반영 (예시: 수정 문장을 페이지 끝에 더한다)
    for (const w of toApply) {
      for (const pid of w.pageIds) {
        const p = get().data[bidId].pages?.find((x) => x.id === pid);
        if (!p || !w.fixText) continue;
        const body = [...p.body.filter((b) => !(w.id === 'W-05' && /가능하다/.test(b.text)) && !(w.id === 'W-06' && /260명/.test(b.text))), { id: uid(pid), text: w.fixText, cardIds: [], checkIds: [] }];
        savePageInternal(bidId, pid, { body }, `약점 ${w.id} 반영(${round}회차 보강)`);
      }
    }
    const improved = new Set(toApply.map((w) => w.evalId));
    const prev = (d.mockEval ?? []).filter((r) => r.round === last);
    const next: MockEvalResult[] = prev.map((r) => {
      if (!improved.has(r.evalId)) return { ...r, round, reason: `변화 없음 — ${r.reason}` };
      const gi = Math.max(0, GRADES.indexOf(r.grade) - 1);
      const applied = toApply.filter((w) => w.evalId === r.evalId).map((w) => w.id).join(', ');
      return { ...r, round, grade: GRADES[gi], reason: `${applied} 반영으로 보완됨. 남은 약점: ${r.reason}` };
    });
    patchData(bidId, (x) => ({
      ...x,
      mockEval: [...(x.mockEval ?? []), ...next],
      weaknesses: x.weaknesses.map((w) => (toApply.some((t) => t.id === w.id) ? { ...w, appliedInRound: round } : w)),
    }));
    return round;
  },
  setCommitmentStatus(bidId: string, id: string, status: Commitment['status']) {
    patchData(bidId, (d) => ({ ...d, commitments: (d.commitments ?? []).map((c) => (c.id === id ? { ...c, status } : c)) }));
  },

  /* ───── 출력 (FE-11) ───── */
  regenerateDeliverables(bidId: string, flags: Deliverable['flags']) {
    const v = bidOf(bidId).draftVersion;
    patchData(bidId, (d) => ({ ...d, deliverables: (d.deliverables ?? []).map((x) => ({ ...x, createdAt: nowIso(), baseVersion: v, flags })) }));
  },

  /* ───── 확인 필요 (FE-12) ───── */
  resolveCheck(bidId: string, checkId: string, status: CheckStatus, value?: string) {
    patchData(bidId, (d) => ({
      ...d,
      checks: d.checks.map((c) => (c.id === checkId ? { ...c, status, value, resolvedBy: status === '미해결' ? undefined : get().worker, resolvedAt: status === '미해결' ? undefined : nowIso() } : c)),
    }));
  },

  /* ───── 프로필 (FE-14) ───── */
  createCard(card: Omit<ProfileCard, 'id' | 'history'>): string {
    const prefix = { 사업영역: 'C-A', 실적: 'C-R', 인력: 'C-H', '프로그램·솔루션': 'C-P', '인프라·인증': 'C-I', '협력 네트워크': 'C-N', '경험 지식': 'C-K' }[card.type];
    const n = get().profile.cards.filter((c) => c.id.startsWith(prefix)).length + 1;
    const id = `${prefix}${String(n).padStart(2, '0')}`;
    set((s) => ({ profile: { ...s.profile, cards: [...s.profile.cards, { ...card, id, history: [] }] } }));
    return id;
  },
  updateCard(id: string, patch: Partial<ProfileCard>) {
    set((s) => ({ profile: { ...s.profile, cards: s.profile.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) } }));
  },
  changeCardStatus(id: string, to: CardStatus, evidence?: { kind: string; location: string; by: string }, note?: string) {
    set((s) => ({
      profile: {
        ...s.profile,
        cards: s.profile.cards.map((c) =>
          c.id !== id
            ? c
            : {
                ...c,
                status: to,
                evidence: to === '확인됨' && evidence ? { ...evidence, at: nowIso() } : c.evidence,
                history: [...c.history, { at: nowIso(), by: evidence?.by || get().worker, from: c.status, to, evidence: evidence ? `${evidence.kind} — ${evidence.location}` : undefined, note }],
              },
        ),
      },
    }));
  },
  extractCandidates(): string[] {
    const src = '2027 준비안(한국관광공사 관광일자리센터 차기 입찰 준비안)';
    const cands: Omit<ProfileCard, 'id' | 'history'>[] = [
      { type: '프로그램·솔루션', title: '(추출 후보) 관광 특성화고 버크만 진로탐색', fields: { 내용: '관광 특성화고 대상 버크만 진로탐색', 대상: '관광 특성화고 학생', '운영 실적': '', 상태: '계획' }, usage: '일반 경험', status: '미확인', baseDate: '2025-11', entity: '제이엠커리어', source: src },
      { type: '협력 네트워크', title: '(추출 후보) 지역관광기업지원센터 협업', fields: { '기관·기업': '지역관광기업지원센터', '협력 범위': '지방 확대 프로그램 공동 운영', '문서 근거': '', '공개 동의 여부': '' }, usage: '일반 경험', status: '미확인', baseDate: '2025-11', entity: '제이엠커리어', source: src },
      { type: '실적', title: '(추출 후보) 경찰 전직지원센터 운영', fields: { 사업명: '경찰 전직지원센터 운영', 발주기관: '경찰청', 기간: '', 금액: '', 역할: '', '성과 수치와 산식': '', '증빙 종류·위치': '' }, usage: '일반 경험', status: '미확인', baseDate: '2025-11', entity: '제이엠커리어', source: src },
    ];
    return cands.map((c) => mockActions.createCard(c));
  },
};

/** 진행이 끝난 실행을 저장소에 확정한다 (앱 전역에서 주기적으로 호출) */
export function commitFinishedRuns(derive: (b: Bid) => { stages: StageState[]; finished: boolean }) {
  for (const b of get().bids) {
    if (!b.run) continue;
    const r = derive(b);
    if (r.finished) mockActions.finalizeRun(b.id, r.stages);
  }
}

export const STAGE_COUNT = STAGES.length;
