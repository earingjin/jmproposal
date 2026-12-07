import type {
  Bid,
  BidData,
  CardStatus,
  CheckItem,
  DraftPage,
  EvalItem,
  Grade,
  Paragraph,
  ProfileCard,
  RuleCheckResult,
  StageState,
  Weakness,
} from '../types';
import { gateStates } from './pipeline';

/** 기준일: 오늘(예시 데이터는 2026-12-04 기준으로 작성됨) */
export const today = () => new Date();

export const fmt = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  if (iso.length <= 10) return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const nowIso = () => new Date().toISOString();

/* ───────── 프로필 ───────── */
/** 성명 마스킹 (BE-13, RFP p.12 "김**") */
export const maskName = (name?: string) => (name ? name.slice(0, 1) + '*'.repeat(Math.max(2, name.length - 1)) : '');

export const STALE_MONTHS = 12;
export function isStale(card: ProfileCard, ref = today()): boolean {
  const [y, m] = card.baseDate.split('-').map(Number);
  if (!y || !m) return false;
  const months = (ref.getFullYear() - y) * 12 + (ref.getMonth() + 1 - m);
  return months >= STALE_MONTHS;
}
export const isAffiliate = (card: ProfileCard) => card.entity !== '제이엠커리어';

export const cardIndex = (cards: ProfileCard[]) => new Map(cards.map((c) => [c.id, c]));

/* ───────── 근거 통제 ───────── */
export interface CardFlag {
  id: string;
  status: CardStatus | '없음';
  excluded: boolean; // G2 제외
  affiliate: boolean;
}
export function cardFlags(ids: string[], cards: Map<string, ProfileCard>, data: BidData): CardFlag[] {
  return ids.map((id) => {
    const c = cards.get(id);
    return {
      id,
      status: c ? c.status : '없음',
      excluded: data.evidenceDecisions[id] === '제외',
      affiliate: c ? isAffiliate(c) : false,
    };
  });
}

export type ParaMark = {
  kind: 'banned' | 'excluded' | 'unverified' | 'rewritable';
  cardIds: string[];
  checkIds: string[];
} | null;

/** 본문 문장 표시: 미확인 근거에 기댄 문장은 표시되고, 확인되면 "다시 쓰기 가능" (FE-09, FE-12) */
export function paragraphMark(p: Paragraph, cards: Map<string, ProfileCard>, data: BidData): ParaMark {
  const banned = p.cardIds.filter((id) => cards.get(id)?.status === '사용 금지');
  if (banned.length) return { kind: 'banned', cardIds: banned, checkIds: [] };
  const excluded = p.cardIds.filter((id) => data.evidenceDecisions[id] === '제외');
  if (excluded.length) return { kind: 'excluded', cardIds: excluded, checkIds: [] };
  const unverified = p.cardIds.filter((id) => cards.get(id)?.status !== '확인됨');
  const linked = p.checkIds.map((cid) => data.checks.find((c) => c.id === cid)).filter(Boolean) as CheckItem[];
  const open = linked.filter((c) => c.status === '미해결').map((c) => c.id);
  if (unverified.length && !linked.length) return { kind: 'unverified', cardIds: unverified, checkIds: [] };
  if (open.length) return { kind: 'unverified', cardIds: unverified, checkIds: open };
  if (p.planned || unverified.length) return { kind: 'rewritable', cardIds: p.cardIds, checkIds: p.checkIds };
  return null;
}

/* ───────── 페이지 ───────── */
export function missingLinks(page: DraftPage): string[] {
  if (page.kind === '조견표') return [];
  const m: string[] = [];
  if (!page.reqIds.length) m.push('요구 ID');
  if (!page.cardIds.length) m.push('근거 ID');
  if (!page.themeIds.length) m.push('핵심 메시지');
  if (!page.evalId) m.push('평가항목');
  return m;
}
export function pageStatus(page: DraftPage): DraftPage['status'] {
  if (missingLinks(page).length) return '작성 불가';
  if (page.needsRewrite) return '다시 작성 필요';
  return page.body.length || page.kind === '조견표' ? '작성됨' : '헤드라인만';
}
/** 페이지가 기대는 근거 중 문제(사용 금지·제외·미확인) */
export function pageEvidenceIssues(page: DraftPage, cards: Map<string, ProfileCard>, data: BidData) {
  const banned = page.cardIds.filter((id) => cards.get(id)?.status === '사용 금지');
  const excluded = page.cardIds.filter((id) => data.evidenceDecisions[id] === '제외');
  const unverified = page.cardIds.filter((id) => cards.get(id) && cards.get(id)!.status === '미확인');
  return { banned, excluded, unverified };
}

export function unlinkedRequirements(data: BidData) {
  if (!data.rfp || !data.pages) return [];
  const linked = new Set(data.pages.flatMap((p) => p.reqIds));
  return data.rfp.requirements.filter((r) => !linked.has(r.id));
}

/* ───────── 규칙 검사 (A단계: 화면에서 결정론적으로 계산, B단계에서 백엔드 스크립트로 이동) ───────── */
const INTERNAL_PHRASES = ['확인 필요', '작성 지시', '검토 의견', 'TODO', '미확인', '[['];

export function bannedPatterns(value: string | null): { label: string; re: RegExp }[] {
  if (!value) return [];
  return [
    { label: '~할 수도 있다', re: /할\s*수도\s*있/ },
    { label: '~이 가능하다', re: /가능하다/ },
    { label: '~을 고려하고 있다', re: /고려하고\s*있/ },
    { label: '~에 동의한다', re: /에\s*동의한/ },
  ];
}

export function ruleChecks(data: BidData, cards: ProfileCard[]): RuleCheckResult[] | null {
  if (!data.rfp || !data.pages) return null;
  // 서버 연결 시: 서버(BE-08)의 계산 결과를 그대로 쓴다. 아래는 예시 데이터용 계산
  if (data.ruleChecks) return data.ruleChecks;
  const cond = (id: string) => data.rfp!.conditions.find((c) => c.id === id);
  const src = (id: string) => {
    const c = cond(id);
    return c && c.value !== null ? { label: `RFP 분석서 · ${c.item}`, page: c.page } : null;
  };
  const pages = data.pages;
  const text = (p: DraftPage) => [p.headline, ...p.body.map((b) => b.text)].join('\n');
  const commit = (item: string) => data.commitments?.find((c) => c.item === item);
  const num = (s?: string) => (s ? Number(s.replace(/[^0-9.]/g, '')) : NaN);
  const out: RuleCheckResult[] = [];

  // 1. 분량
  const len = cond('C-LEN');
  if (len?.numeric != null) {
    const actual = pages.length;
    out.push({
      id: 'RC-LEN', item: '분량', verdict: actual <= len.numeric ? '통과' : '위반',
      standard: `${len.numeric}쪽 이내`, standardSource: src('C-LEN'), actual: `${actual}쪽`,
      pageIds: actual > len.numeric ? pages.slice(len.numeric).map((p) => p.id) : [],
    });
  } else out.push({ id: 'RC-LEN', item: '분량', verdict: '검사 못 함', standard: null, standardSource: null, actual: `${pages.length}쪽`, pageIds: [] });

  // 2~4. 인력·예산·과업 수량
  const qty = (id: string, rcId: string, item: string, commitItem: string, cmp: 'gte' | 'lte' | 'eq', pageIds: string[]) => {
    const c = cond(id);
    const cm = commit(commitItem);
    if (!c || c.numeric == null) {
      out.push({ id: rcId, item, verdict: '검사 못 함', standard: null, standardSource: null, actual: cm?.value ?? '—', pageIds: [] });
      return;
    }
    const v = num(cm?.value);
    const ok = isNaN(v) ? false : cmp === 'gte' ? v >= c.numeric : cmp === 'lte' ? v <= c.numeric : v === c.numeric;
    out.push({ id: rcId, item, verdict: ok ? '통과' : '위반', standard: c.value, standardSource: src(id), actual: cm?.value ?? '값 없음', pageIds: ok ? [] : pageIds });
  };
  qty('C-STAFF', 'RC-STAFF', '상근 인원', '상근 인력', 'gte', ['P19']);
  qty('C-HOURS', 'RC-HOURS', '비상주 컨설턴트 시간', '비상주 컨설턴트 시간', 'gte', ['P21']);
  qty('C-NEWBUDGET', 'RC-BUDGET', '신규사업 예산', '신규사업 예산', 'lte', ['P32']);

  // 5. 금지 표현
  const banned = cond('C-BANNED');
  if (banned?.value) {
    const pats = bannedPatterns(banned.value);
    const hits: { page: string; label: string }[] = [];
    for (const p of pages) for (const pt of pats) if (pt.re.test(text(p))) hits.push({ page: p.id, label: pt.label });
    out.push({
      id: 'RC-BANNED', item: '금지 표현', verdict: hits.length ? '위반' : '통과', standard: '0건', standardSource: src('C-BANNED'),
      actual: hits.length ? `${hits.length}건 (${[...new Set(hits.map((h) => h.label))].join(', ')})` : '0건',
      pageIds: [...new Set(hits.map((h) => h.page))],
    });
  } else out.push({ id: 'RC-BANNED', item: '금지 표현', verdict: '검사 못 함', standard: null, standardSource: null, actual: '—', pageIds: [] });

  // 6. 성명 마스킹 — 인력 카드의 실명이 본문에 그대로 있는지
  const names = cards.filter((c) => c.type === '인력' && c.fields['성명']).map((c) => c.fields['성명']);
  const nameHits = pages.filter((p) => names.some((n) => n.length > 1 && text(p).includes(n)));
  out.push({
    id: 'RC-MASK', item: '성명 마스킹', verdict: cond('C-MASK') ? (nameHits.length ? '위반' : '통과') : '검사 못 함',
    standard: cond('C-MASK') ? '실명 0건' : null, standardSource: src('C-MASK'), actual: `${nameHits.length}건`, pageIds: nameHits.map((p) => p.id),
  });

  // 7. 요구 ID 누락
  const unl = unlinkedRequirements(data);
  out.push({
    id: 'RC-REQ', item: '요구 ID 누락', verdict: unl.length ? '위반' : '통과', standard: `요구사항 ${data.rfp.requirements.length}건 전부 대응`,
    standardSource: { label: 'RFP 분석서 · 요구사항 대응표', page: 12 },
    actual: unl.length ? `누락 ${unl.length}건 (${unl.map((r) => r.id).join(', ')})` : '누락 0건', pageIds: [],
  });

  // 8. 수치 불일치
  const mmHits: { id: string; page: string }[] = [];
  for (const mm of data.rfp.mismatches) {
    if (!mm.pattern) continue;
    const re = new RegExp(mm.pattern);
    for (const p of pages) if (re.test(text(p))) mmHits.push({ id: mm.id, page: p.id });
  }
  out.push({
    id: 'RC-MISMATCH', item: '수치 불일치', verdict: mmHits.length ? '위반' : '통과',
    standard: data.rfp.mismatches.map((m) => `${m.item} ${m.reference ?? ''}`).join(', ') || '불일치 0건',
    standardSource: { label: 'RFP 분석서 · 수치 불일치', page: data.rfp.mismatches[0]?.values[0]?.page ?? null },
    actual: mmHits.length ? `${mmHits.length}건 (RFP와 다른 값 사용)` : '0건', pageIds: mmHits.map((h) => h.page),
  });

  // 9. 내부 문구 혼입
  const internal = pages.filter((p) => INTERNAL_PHRASES.some((w) => text(p).includes(w)));
  out.push({
    id: 'RC-INTERNAL', item: '내부 문구 혼입', verdict: internal.length ? '위반' : '통과', standard: '0건',
    standardSource: { label: '제품 원칙 P3 (본문과 내부 메모 분리)', page: null }, actual: `${internal.length}건`, pageIds: internal.map((p) => p.id),
  });

  // 10. 발표 시간 (기준값 미추출 예시)
  const pt = cond('C-PT-TIME');
  if (data.presentation) {
    const total = data.presentation.sections.reduce((a, s) => a + s.minutes, 0);
    out.push({
      id: 'RC-PT', item: '발표 시간', verdict: pt?.numeric != null ? (total <= pt.numeric ? '통과' : '위반') : '검사 못 함',
      standard: pt?.value ?? null, standardSource: pt?.value ? src('C-PT-TIME') : null, actual: `${total}분`, pageIds: [],
    });
  }
  return out;
}

/* ───────── 모의 평가 ───────── */
export const GRADE_RATIO: Record<Grade, number> = { A: 1, B: 0.9, C: 0.8, D: 0.7, E: 0.6 };
export const GRADES: Grade[] = ['A', 'B', 'C', 'D', 'E'];
export const lossOf = (w: Weakness, items: EvalItem[]) => {
  const ev = items.find((e) => e.id === w.evalId);
  return ev ? Math.round(ev.points * w.lossRate * 100) / 100 : 0;
};

/* ───────── 미결·미해결 집계 ───────── */
export function openSummary(bid: Bid, data: BidData, stages: StageState[], cards: ProfileCard[]) {
  const gs = gateStates(stages, data.decisions);
  const pendingGates = (Object.keys(gs) as (keyof typeof gs)[]).filter((g) => gs[g] === '판단 필요');
  const openChecks = data.checks.filter((c) => c.status === '미해결');
  const rc = ruleChecks(data, cards) ?? [];
  const violations = rc.filter((r) => r.verdict === '위반');
  return { gateStates: gs, pendingGates, openChecks, violations, bid };
}

export const versionLabel = (bid: Bid) => `실행 #${bid.runCount} · 초안 v${bid.draftVersion}`;
