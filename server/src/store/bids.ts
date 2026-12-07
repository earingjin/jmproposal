/**
 * 입찰 저장소 (BE-01, BE-12). 화면에 주는 데이터는 8절 계약(web/src/types.ts)과 같은 모양이다.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  Bid,
  BidData,
  CheckItem,
  Commitment,
  Decision,
  Deliverable,
  DraftPage,
  EvidenceDecision,
  FitSummary,
  Gate,
  HumanInput,
  MockEvalResult,
  Note,
  OutlineItem,
  PageVersion,
  PageVisual,
  Paragraph,
  Presentation,
  RfpAnalysis,
  RuleCheckResult,
  SourceFile,
  StageState,
  Strategy,
  Strength,
  Weakness,
  WinTheme,
} from '../../../web/src/types';
import { STAGES } from '../../../web/src/types';
import { appendJsonl, BID_DIRS, bidDir, bidPath, bidsRoot, ensureDir, exists, listDir, readJson, readJsonl, writeJson } from './fsStore';
import { getCards, priorApprovals } from './profile';
import { ruleChecks } from '../rules/ruleChecks';
import { knownNames, maskNames } from '../security/protect';
import { HttpError, nowIso, pad2, shortId } from '../util';

/* ───────── 파일 위치 (8절 저장 위치) ───────── */
export const F = {
  bid: 'bid.json',
  manifest: 'source/manifest.json',
  inputs: 'source/inputs.json',
  extract: (sid: string) => `1_rfp/extract/${sid}.json`,
  rfp: '1_rfp/analysis.json',
  fit: '2_fit/fit.json',
  strengths: '2_fit/strengths.json',
  evidence: '2_fit/evidence_decisions.json',
  strategies: '3_strategy/strategies.json',
  selection: '3_strategy/selection.json',
  themes: '3_strategy/themes.json',
  outline: '4_draft/outline.json',
  order: '4_draft/order.json',
  page: (pid: string) => `4_draft/pages/${pid}.json`,
  pageHistory: (pid: string) => `4_draft/history/${pid}`,
  notes: '4_draft/notes/notes.json',
  ruleChecks: '5_eval/rule_checks.json',
  mockEval: '5_eval/mock_eval.json',
  weaknesses: '5_eval/weaknesses.json',
  commitments: '5_eval/commitments.json',
  reviewerInputs: '5_eval/reviewer_inputs.jsonl',
  deliverables: '6_out/deliverables.json',
  presentation: '6_out/presentation.json',
  checks: 'checks.json',
  decisions: 'decisions.jsonl',
  aiLog: 'logs/ai.jsonl',
  runLog: 'logs/run.jsonl',
} as const;

export const STAGE_FILES: Record<number, string[]> = {
  1: [F.rfp],
  2: [F.fit],
  3: [F.strengths],
  4: [F.strategies, F.themes],
  5: [F.outline, F.order],
  6: [F.ruleChecks, F.mockEval],
  7: [F.deliverables],
};
/** 각 단계가 쓰는 폴더 — 다시 실행할 때 비우는 범위 */
export const STAGE_OUTPUT_DIRS: Record<number, string[]> = { 1: ['1_rfp'], 2: [], 3: [], 4: ['3_strategy'], 5: ['4_draft'], 6: ['5_eval'], 7: ['6_out'] };

/* ───────── 이름 마스킹 저장 ───────── */
function maskDeep<T>(v: T, names: string[]): T {
  if (!names.length) return v;
  if (typeof v === 'string') return maskNames(v, names) as T;
  if (Array.isArray(v)) return v.map((x) => maskDeep(x, names)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x, names)])) as T;
  return v;
}
/**
 * 입찰 폴더에 쓰는 JSON은 인력 실명을 가린 뒤 저장한다 (BE-13).
 * 예외: 초안 페이지(4_draft/pages, history)는 사람이 고친 그대로 둔다 — 실명이 들어가면 규칙 검사(BE-08)가 찾아 알리고,
 * 출력물(BE-10)과 AI 전송에서는 항상 가린다.
 */
export function put(bidId: string, rel: string, value: unknown, mask = true) {
  writeJson(bidPath(bidId, rel), mask ? maskDeep(value, knownNames(getCards())) : value);
}
export const get = <T>(bidId: string, rel: string, fallback: T): T => readJson<T>(bidPath(bidId, rel), fallback);
export const has = (bidId: string, rel: string) => exists(bidPath(bidId, rel));

/* ───────── 입찰 ───────── */
const waitingStages = (): StageState[] => STAGES.map((s) => ({ no: s.no, status: '대기' }));

export function listBids(): Bid[] {
  ensureDir(bidsRoot());
  return listDir(bidsRoot())
    .filter((d) => exists(path.join(bidsRoot(), d, F.bid)))
    .map((d) => readJson<Bid>(path.join(bidsRoot(), d, F.bid), null as unknown as Bid))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function getBid(bidId: string): Bid {
  const b = readJson<Bid | null>(bidPath(bidId, F.bid), null);
  if (!b) throw new HttpError(404, `입찰 없음: ${bidId}`);
  return b;
}
export function saveBid(b: Bid) {
  writeJson(bidPath(b.id, F.bid), b);
}
export function patchBid(bidId: string, fn: (b: Bid) => Bid): Bid {
  const b = fn(getBid(bidId));
  saveBid(b);
  return b;
}

export function createBid(input: { name: string; client?: string | null; deadline?: string | null }): Bid {
  if (!input.name?.trim()) throw new HttpError(400, '사업명이 없습니다');
  const d = new Date();
  const id = `bid-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${shortId()}`;
  for (const sub of BID_DIRS) ensureDir(bidPath(id, sub));
  const bid: Bid = {
    id,
    name: input.name.trim(),
    client: input.client?.trim() || null,
    deadline: input.deadline?.trim() || null,
    createdAt: nowIso(),
    stages: waitingStages(),
    run: null,
    runCount: 0,
    draftVersion: 0,
    isSample: false,
    job: null,
    metrics: {},
  };
  saveBid(bid);
  writeJson(bidPath(id, F.manifest), []);
  writeJson(bidPath(id, F.inputs), []);
  writeJson(bidPath(id, F.checks), []);
  fs.writeFileSync(bidPath(id, F.decisions), '');
  return bid;
}

export const versionLabel = (b: Bid) => `실행 #${b.runCount} · 초안 v${b.draftVersion}`;

/* ───────── 원본 자료 (source/ — 등록 후 바꾸지 않는다) ───────── */
export const getSources = (bidId: string) => get<SourceFile[]>(bidId, F.manifest, []);
export const sourceFilePath = (bidId: string, s: SourceFile) => bidPath(bidId, 'source', `${s.id}${path.extname(s.fileName)}`);

export function addSourceRecord(bidId: string, s: SourceFile) {
  writeJson(bidPath(bidId, F.manifest), [...getSources(bidId), s]);
}
export function removeSource(bidId: string, sourceId: string) {
  const b = getBid(bidId);
  if (b.runCount > 0) throw new HttpError(409, '제안을 시작한 뒤에는 원본 자료를 지울 수 없습니다 (source/는 등록 후 바꾸지 않음)');
  const list = getSources(bidId);
  const s = list.find((x) => x.id === sourceId);
  if (!s) throw new HttpError(404, `자료 없음: ${sourceId}`);
  const fp = sourceFilePath(bidId, s);
  if (fs.existsSync(fp)) fs.chmodSync(fp, 0o666); // 읽기 전용으로 저장해 두었으므로 풀고 지운다
  fs.rmSync(fp, { force: true });
  writeJson(bidPath(bidId, F.manifest), list.filter((x) => x.id !== sourceId));
}

export function setHumanInput(bidId: string, field: HumanInput['field'], content: string, author: string) {
  const list = get<HumanInput[]>(bidId, F.inputs, []);
  writeJson(bidPath(bidId, F.inputs), [...list.filter((h) => h.field !== field), { field, content, author, writtenAt: nowIso() }]);
}

/* ───────── 결정 기록 (decisions.jsonl — 추가만 한다, BE-12) ───────── */
export function appendDecision(bidId: string, d: { gate: Gate; who: string; what: string; why: string; openIssues?: string[] }): Decision {
  if (!d.who?.trim()) throw new HttpError(400, '누가 결정했는지 적어야 합니다');
  if (!d.why?.trim()) throw new HttpError(400, '결정 이유를 적어야 저장됩니다');
  const bid = getBid(bidId);
  const rec: Decision = { id: `D-${Date.now().toString(36)}-${shortId()}`, gate: d.gate, who: d.who, at: nowIso(), version: versionLabel(bid), what: d.what, why: d.why, openIssues: d.openIssues };
  appendJsonl(bidPath(bidId, F.decisions), maskDeep(rec, knownNames(getCards())));
  return rec;
}
export const getDecisions = (bidId: string) => readJsonl<Decision>(bidPath(bidId, F.decisions));

/* ───────── 확인 필요 (입찰 폴더) ───────── */
export const getChecks = (bidId: string) => get<CheckItem[]>(bidId, F.checks, []);
/** 단계가 만든 확인 필요 항목을 합친다. 같은 ID는 사람이 바꾼 상태를 지킨다 */
export function mergeChecks(bidId: string, incoming: CheckItem[], scope: (c: CheckItem) => boolean) {
  const cur = getChecks(bidId);
  const byId = new Map(cur.map((c) => [c.id, c]));
  const kept = cur.filter((c) => !scope(c) || incoming.some((n) => n.id === c.id) || c.status !== '미해결');
  const merged = kept.map((c) => {
    const n = incoming.find((x) => x.id === c.id);
    return n ? { ...n, status: c.status, value: c.value, resolvedBy: c.resolvedBy, resolvedAt: c.resolvedAt } : c;
  });
  for (const n of incoming) if (!byId.has(n.id)) merged.push(n);
  put(bidId, F.checks, merged);
}

/* ───────── 페이지와 판 (BE-07, BE-12) ───────── */
export const getOrder = (bidId: string) => get<string[]>(bidId, F.order, []);
export function getPage(bidId: string, pid: string): DraftPage | null {
  return get<DraftPage | null>(bidId, F.page(pid), null);
}
export function pageHistory(bidId: string, pid: string): PageVersion[] {
  const dir = bidPath(bidId, F.pageHistory(pid));
  return listDir(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson<PageVersion>(path.join(dir, f), null as unknown as PageVersion))
    .sort((a, b) => a.version - b.version);
}

export function missingLinks(p: DraftPage): string[] {
  if (p.kind === '조견표') return [];
  const m: string[] = [];
  if (!p.reqIds.length) m.push('요구 ID');
  if (!p.cardIds.length) m.push('근거 ID');
  if (!p.themeIds.length) m.push('핵심 메시지');
  if (!p.evalId) m.push('평가항목');
  return m;
}
export function computeStatus(p: DraftPage): DraftPage['status'] {
  if (missingLinks(p).length) return '작성 불가';
  if (p.needsRewrite) return '다시 작성 필요';
  return p.body.length || p.kind === '조견표' ? '작성됨' : '헤드라인만';
}

/** 페이지 파일에는 현재 판만 둔다. 이전 판은 history/<페이지>/v<n>.json */
export function writePage(bidId: string, p: DraftPage) {
  const { history: _h, ...rest } = p;
  put(bidId, F.page(p.id), { ...rest, history: [], status: computeStatus(p) }, false);
}

export function savePage(bidId: string, pid: string, next: { headline?: string; body?: Paragraph[]; visual?: PageVisual | null }, reason: string, extra?: Partial<DraftPage>): DraftPage {
  const p = getPage(bidId, pid);
  if (!p) throw new HttpError(404, `페이지 없음: ${pid}`);
  const prev: PageVersion = { version: p.version, headline: p.headline, body: p.body, visual: p.visual ?? null, updatedAt: p.updatedAt, reason };
  put(bidId, `${F.pageHistory(pid)}/v${String(p.version).padStart(4, '0')}.json`, prev, false);
  const np: DraftPage = { ...p, ...extra, headline: next.headline ?? p.headline, body: next.body ?? p.body, visual: next.visual === undefined ? (p.visual ?? null) : next.visual, version: p.version + 1, updatedAt: nowIso(), history: [] };
  writePage(bidId, np);
  patchBid(bidId, (b) => ({ ...b, draftVersion: b.draftVersion + 1 }));
  return { ...np, history: pageHistory(bidId, pid) };
}

export function revertPage(bidId: string, pid: string): DraftPage {
  const h = pageHistory(bidId, pid);
  const last = h[h.length - 1];
  if (!last) throw new HttpError(409, '되돌릴 이전 판이 없습니다');
  return savePage(bidId, pid, { headline: last.headline, body: last.body, visual: last.visual ?? null }, `판 ${last.version}으로 되돌림`);
}

export function getPages(bidId: string, withHistory = true): DraftPage[] | null {
  if (!has(bidId, F.order)) return null;
  return getOrder(bidId)
    .map((pid) => getPage(bidId, pid))
    .filter((p): p is DraftPage => !!p)
    .map((p) => ({ ...p, status: computeStatus(p), history: withHistory ? pageHistory(bidId, p.id) : [] }));
}

/* ───────── 조회: 입찰 1건의 작업 데이터 (8절) ───────── */
export function getSelection(bidId: string) {
  return get<{ selectedStrategyId: string | null; draftBasisStrategyId: string | null }>(bidId, F.selection, { selectedStrategyId: null, draftBasisStrategyId: null });
}
export function currentThemes(bidId: string): WinTheme[] | null {
  const all = get<Record<string, WinTheme[]> | null>(bidId, F.themes, null);
  if (!all) return null;
  const sel = getSelection(bidId);
  return all[sel.selectedStrategyId ?? sel.draftBasisStrategyId ?? ''] ?? null;
}

export function getBidData(bidId: string): BidData {
  getBid(bidId);
  const sel = getSelection(bidId);
  const rfp = get<RfpAnalysis | null>(bidId, F.rfp, null);
  const pages = getPages(bidId);
  const commitments = get<Commitment[] | null>(bidId, F.commitments, null);
  const presentation = get<Presentation | null>(bidId, F.presentation, null);
  return {
    sources: getSources(bidId),
    humanInputs: get<HumanInput[]>(bidId, F.inputs, []),
    rfp,
    fit: get<FitSummary | null>(bidId, F.fit, null),
    strengths: get<Strength[] | null>(bidId, F.strengths, null),
    evidenceDecisions: get<Record<string, EvidenceDecision>>(bidId, F.evidence, {}),
    strategies: get<Strategy[] | null>(bidId, F.strategies, null),
    selectedStrategyId: sel.selectedStrategyId,
    draftBasisStrategyId: sel.draftBasisStrategyId,
    themes: currentThemes(bidId),
    outline: get<OutlineItem[] | null>(bidId, F.outline, null),
    pages,
    notes: get<Note[]>(bidId, F.notes, []),
    mockEval: get<MockEvalResult[] | null>(bidId, F.mockEval, null),
    weaknesses: get<Weakness[]>(bidId, F.weaknesses, []),
    commitments,
    deliverables: get<Deliverable[] | null>(bidId, F.deliverables, null),
    presentation,
    checks: getChecks(bidId),
    decisions: getDecisions(bidId),
    priorApprovals: priorApprovals(bidId),
    // 규칙 검사는 AI 없는 계산이라 읽을 때마다 현재 초안으로 다시 계산한다 (화면과 서버가 같은 결과를 본다)
    ruleChecks: rfp && pages ? ruleChecks({ rfp, pages, cards: getCards(), commitments, presentation }) : null,
  };
}

export const getRuleChecks = (bidId: string) => get<RuleCheckResult[] | null>(bidId, F.ruleChecks, null);

export function runLog(bidId: string, rec: object) {
  appendJsonl(bidPath(bidId, F.runLog), { at: nowIso(), ...rec });
}

export const bidExists = (bidId: string) => {
  try {
    return exists(path.join(bidDir(bidId), F.bid));
  } catch {
    return false;
  }
};
