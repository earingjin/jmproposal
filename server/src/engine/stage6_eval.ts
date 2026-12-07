/**
 * ⑥ 규칙 검사·모의 평가·보강 (BE-08, BE-09)
 * - 규칙 검사는 스크립트(rules/ruleChecks.ts) — AI 없음.
 * - 모의 평가는 독립 검수자: 초안 본문, RFP 분석서, 근거 목록만 받는다. 작성 대화·내부 메모·확인 필요 목록은 주지 않는다.
 *   검수자에게 넘긴 입력은 5_eval/reviewer_inputs.jsonl에 남긴다.
 * - 사람이 채택(또는 수정)한 약점만 본문에 반영하고, 반영 후 다시 평가한다(회차별 등급 변화 기록).
 * - G4용 약속 목록(인력·예산·목표 수치)은 AI가 본문에서 뽑고, 검산은 스크립트가 한다.
 */
import type { Commitment, DraftPage, EvalItem, Grade, MockEvalResult, Perspective, RfpAnalysis, Weakness } from '../../../web/src/types';
import { appendJsonl } from '../store/fsStore';
import { bidPath } from '../store/fsStore';
import { F, get, getBidData, getPages, getSources, put } from '../store/bids';
import { getCards } from '../store/profile';
import { ruleChecks } from '../rules/ruleChecks';
import { toBase, visualText } from '../rules/text';
import { HttpError, nowIso } from '../util';
import { ai, getExtraction, S, wrapData } from './common';
import { rewritePages } from './stage5_draft';
import { pagesAsText } from '../extract/extract';

const PERSPECTIVES: Perspective[] = ['평가위원', '경쟁사', '사업책임자'];
const GRADES: Grade[] = ['A', 'B', 'C', 'D', 'E'];

/** 평가 대상: 페이지가 배정된 평가항목(없으면 가격을 뺀 하위 항목) */
function evalTargets(rfp: RfpAnalysis, pages: DraftPage[] | null): EvalItem[] {
  const ids = new Set((pages ?? []).map((p) => p.evalId).filter(Boolean));
  const leaves = rfp.evalItems.filter((e) => e.kind !== '가격' && !rfp.evalItems.some((c) => c.parentId === e.id));
  return ids.size ? leaves.filter((e) => ids.has(e.id)) : leaves.filter((e) => e.kind === '비계량').length ? leaves.filter((e) => e.kind === '비계량') : leaves;
}

/* ───────── 규칙 검사 ───────── */
export function runRuleChecks(bidId: string) {
  const d = getBidData(bidId);
  if (!d.rfp || !d.pages) throw new HttpError(409, '앞 단계 결과 없음 — RFP 분석서·초안');
  const r = ruleChecks({ rfp: d.rfp, pages: d.pages, cards: getCards(), commitments: d.commitments, presentation: d.presentation });
  put(bidId, F.ruleChecks, r);
  return r;
}

/* ───────── 모의 평가 ───────── */
const reviewSchema = S.obj({
  results: S.arr(S.obj({ perspective: S.enum(PERSPECTIVES), evalId: S.str(), grade: S.enum(GRADES), reason: S.str() })),
  weaknesses: S.arr(
    S.obj({
      perspective: S.enum(PERSPECTIVES),
      text: S.str('약점'),
      evalId: S.str(),
      pageIds: S.arr(S.str(), '관련 페이지 ID'),
      lossRate: S.num('그 평가항목 배점 대비 손실 추정 비율(0~1)'),
      direction: S.str('수정 방향'),
    }),
  ),
});
type RawReview = { results: Omit<MockEvalResult, 'round'>[]; weaknesses: Omit<Weakness, 'id' | 'round'>[] };

const REVIEW_SYSTEM = (targets: EvalItem[]) => `당신은 이 입찰의 독립 검수자다. 작성 과정은 모른다. 받은 제안서 본문을 RFP의 평가표 그대로 채점한다.
- 관점 세 가지(평가위원 / 경쟁사 / 사업책임자) 각각에서, 평가항목마다 등급(A~E)과 이유를 매긴다.
  평가위원: 평가 기준 충족도. 경쟁사: 우리보다 나은 제안을 낼 수 있는 빈틈. 사업책임자: 실제로 수행할 수 있는 약속인가.
- 평가항목: ${targets.map((e) => `${e.id} ${e.name}(${e.points}점) — ${e.criteria.join(' / ')}`).join('; ')}
- 약점은 점수 손실이 큰 것부터, 관련 페이지 ID와 수정 방향을 적는다. 근거 없는 주장, 산식·예산·KPI 부재, 위기관리 부재, 수치·기한 오기를 특히 본다.
- 이것은 수정 우선순위를 정하는 내부 지표다. 실제 점수 예측이 아니다.`;

function draftForReviewer(pages: DraftPage[]) {
  // 본문만: 헤드라인과 문단. 내부 메모·확인 필요·작성 지시는 넣지 않는다
  return pages.filter((p) => p.kind !== '조견표').map((p) => `<page id="${p.id}" eval="${p.evalId}">\n# ${p.headline}\n${p.body.map((b) => b.text).join('\n')}${p.visual ? `\n[시각 자료: ${p.visual.layout}]\n${visualText(p.visual)}` : ''}\n</page>`).join('\n');
}
function rfpForReviewer(rfp: RfpAnalysis) {
  return [
    ...rfp.evalItems.map((e) => `- ${e.id} ${e.name} ${e.points}점 [${e.kind}] ${e.criteria.join(' / ')}`),
    ...rfp.requirements.map((r) => `- ${r.id} [${r.type}] ${r.text} (p.${r.page ?? '미추출'})`),
    ...rfp.conditions.filter((c) => c.value).map((c) => `- ${c.item}: ${c.value}`),
    ...rfp.problems.map((p) => `- 발주기관 문제: ${p.text}`),
  ].join('\n');
}
function evidenceForReviewer(pages: DraftPage[]) {
  const used = new Set(pages.flatMap((p) => p.body.flatMap((b) => b.cardIds)));
  return getCards()
    .filter((c) => used.has(c.id))
    .map((c) => `- ${c.id} ${c.title} | 상태 ${c.status} | 수행 법인 ${c.entity}`)
    .join('\n');
}

async function review(bidId: string, rfp: RfpAnalysis, draftText: string, evidence: string, targets: EvalItem[], round: number, label: string, noCache = false) {
  const inputs = { draft: draftText.length, rfpAnalysis: true, evidenceList: evidence.length };
  // 검수자 입력 기록: 무엇을 넘겼는가 (작성 대화·내부 메모 없음)
  appendJsonl(bidPath(bidId, F.reviewerInputs), {
    at: nowIso(),
    round,
    label,
    given: ['초안 본문(헤드라인·문단)', 'RFP 분석서(평가항목·요구사항·기준값·문제)', '근거 목록(카드 ID·제목·상태·법인)'],
    notGiven: ['작성 대화·프롬프트', '내부 메모(4_draft/notes)', '확인 필요 목록', '결정 기록'],
    chars: inputs,
  });
  return ai<RawReview>(bidId, {
    task: `stage6.mock-eval.${label}`,
    noCache,
    inputs: ['초안 본문', F.rfp, '근거 목록'],
    system: REVIEW_SYSTEM(targets),
    prompt: [wrapData('RFP 분석서', rfpForReviewer(rfp)), wrapData('근거 목록', evidence || '(없음)'), wrapData('제안서 본문', draftText)].join('\n\n'),
    schema: reviewSchema,
  });
}

function normalizeReview(raw: RawReview, targets: EvalItem[], round: number, pageIds: Set<string>, firstWeaknessNo: number) {
  const ok = new Set(targets.map((e) => e.id));
  const results: MockEvalResult[] = [];
  for (const p of PERSPECTIVES)
    for (const e of targets) {
      const r = raw.results.find((x) => x.perspective === p && x.evalId === e.id);
      results.push({ round, perspective: p, evalId: e.id, grade: r?.grade ?? 'C', reason: r?.reason ?? '검수 결과 없음' });
    }
  const pts = new Map(targets.map((e) => [e.id, e.points]));
  const weaknesses: Weakness[] = raw.weaknesses
    .filter((w) => ok.has(w.evalId))
    .map((w) => ({ ...w, lossRate: Math.min(1, Math.max(0, w.lossRate)), pageIds: w.pageIds.filter((p) => pageIds.has(p)) }))
    .sort((a, b) => pts.get(b.evalId)! * b.lossRate - pts.get(a.evalId)! * a.lossRate)
    .map((w, i) => ({ ...w, id: `W-${String(firstWeaknessNo + i).padStart(2, '0')}`, round }));
  return { results, weaknesses };
}

/* ───────── 약속 목록 (G4) ───────── */
const commitSchema = S.obj({
  commitments: S.arr(
    S.obj({
      item: S.str('예: 상근 인력, 비상주 컨설턴트 시간, 신규사업 예산, 취업자 목표'),
      value: S.str('본문에 적힌 값(단위 포함)'),
      total: S.nul(S.num('값의 수치')),
      unit: S.str(),
      components: S.arr(S.obj({ label: S.str(), value: S.num() }), '본문이 "이 값은 다음의 합"이라고 밝힌 내역만, 값과 같은 단위로. 아니면 빈 배열'),
      pageIds: S.arr(S.str()),
    }),
  ),
});
type RawCommit = { commitments: { item: string; value: string; total: number | null; unit: string; components: { label: string; value: number }[]; pageIds: string[] }[] };

async function buildCommitments(bidId: string, rfp: RfpAnalysis, pages: DraftPage[]): Promise<Commitment[]> {
  const raw = await ai<RawCommit>(bidId, {
    task: 'stage6.commitments',
    inputs: ['초안 본문'],
    system: '제안서 본문에서 발주기관에 하는 약속(인력 수, 투입 시간, 예산, 목표 수치)을 뽑는다. 값은 본문에 적힌 그대로. components에는 본문이 그 값의 구성(합하면 그 값이 되어야 하는 내역)으로 적은 수치만, 값과 같은 단위로 넣는다(예: 상근 5명 = PM 1명 + 컨설턴트 4명). 단위가 다르거나 합계 관계가 아니면 빈 배열. 계산하지 않는다.',
    prompt: wrapData('제안서 본문', draftForReviewer(pages)),
    schema: commitSchema,
  });
  const prev = get<Commitment[]>(bidId, F.commitments, []);
  // 검산 내역(사람이 손으로 다시 계산해 볼 수 있게)
  put(bidId, '5_eval/commitments_detail.json', raw.commitments.map((c, i) => ({ id: `CM-${String(i + 1).padStart(2, '0')}`, ...c })));
  return raw.commitments.map((c, i) => {
    // 검산(스크립트): 내역 합계 = 적힌 값, RFP 기준값과 비교
    const notes: string[] = [];
    let ok: boolean | null = null;
    if (c.total !== null && c.components.length >= 2) {
      const sum = c.components.reduce((a, x) => a + x.value, 0);
      const eq = Math.abs(sum - c.total) < 1e-6;
      notes.push(`내역 합계 ${sum.toLocaleString('ko-KR')} ${eq ? '=' : '≠'} 적힌 값 ${c.total.toLocaleString('ko-KR')}`);
      ok = eq;
    }
    const std = rfp.conditions.find((k) => k.match && k.numeric != null && k.value && k.match.keywords.some((w) => c.item.includes(w)));
    if (std && c.total !== null) {
      const a = toBase(c.total, c.unit).v;
      const b = toBase(std.numeric!, std.unit ?? std.match!.unit).v;
      const pass = std.match!.compare === 'gte' ? a >= b : std.match!.compare === 'lte' ? a <= b : a === b;
      notes.push(`RFP 기준 ${std.value} → ${pass ? '충족' : '위반'}`);
      ok = ok === false ? false : pass;
    }
    const id = `CM-${String(i + 1).padStart(2, '0')}`;
    const old = prev.find((p) => p.item === c.item);
    return { id, item: c.item, value: c.value, check: notes.join(' / ') || '검산할 내역·기준 없음', checkOk: ok, status: old?.status ?? '미확정' };
  });
}

/* ───────── 단계 실행: 1회차 ───────── */
export async function runStage6(bidId: string) {
  const d = getBidData(bidId);
  if (!d.rfp || !d.pages) throw new Error('앞 단계 결과 없음 — 1_rfp/, 4_draft/');
  const pages = d.pages;
  const targets = evalTargets(d.rfp, pages);
  const [raw, commitments] = await Promise.all([review(bidId, d.rfp, draftForReviewer(pages), evidenceForReviewer(pages), targets, 1, 'round1'), buildCommitments(bidId, d.rfp, pages)]);
  const { results, weaknesses } = normalizeReview(raw, targets, 1, new Set(pages.map((p) => p.id)), 1);
  put(bidId, F.mockEval, results);
  put(bidId, F.weaknesses, weaknesses);
  put(bidId, F.commitments, commitments);
  put(bidId, '5_eval/rounds.json', [{ round: 1, at: nowIso(), applied: [], changes: [] }]);
  runRuleChecks(bidId);
}

/* ───────── 약점 판단과 다시 평가 ───────── */
export function decideWeakness(bidId: string, wid: string, decision: Weakness['decision'], reason: string, by: string, modifiedDirection?: string) {
  if (!reason?.trim()) throw new HttpError(400, '판단 이유를 적어야 저장됩니다');
  if (!['채택', '수정', '기각'].includes(decision ?? '')) throw new HttpError(400, '판단은 채택 / 수정 / 기각 중 하나입니다');
  if (decision === '수정' && !modifiedDirection?.trim()) throw new HttpError(400, '"수정"은 고친 수정 방향이 있어야 합니다');
  const ws = get<Weakness[]>(bidId, F.weaknesses, []);
  const w = ws.find((x) => x.id === wid);
  if (!w) throw new HttpError(404, `약점 없음: ${wid}`);
  put(bidId, F.weaknesses, ws.map((x) => (x.id === wid ? { ...x, decision, reason, modifiedDirection, decidedBy: by, decidedAt: nowIso() } : x)));
}

/** 채택·수정된 약점만 해당 페이지에 반영하고 다음 회차를 평가한다 */
export async function reevaluate(bidId: string) {
  const d = getBidData(bidId);
  if (!d.rfp || !d.pages || !d.mockEval) throw new HttpError(409, '앞 단계 결과 없음 — 1회차 모의 평가');
  const last = Math.max(...d.mockEval.map((r) => r.round));
  const round = last + 1;
  const toApply = d.weaknesses.filter((w) => (w.decision === '채택' || w.decision === '수정') && !w.appliedInRound);
  // 페이지별로 수정 방향을 모아 그 페이지만 다시 쓴다(기각·미결 약점의 페이지는 건드리지 않는다)
  const byPage = new Map<string, string[]>();
  for (const w of toApply) for (const pid of w.pageIds) byPage.set(pid, [...(byPage.get(pid) ?? []), `${w.id}: ${w.decision === '수정' ? w.modifiedDirection : w.direction}`]);
  for (const [pid, dirs] of byPage) await rewritePages(bidId, [pid], `모의 평가 ${last}회차 약점 반영 — ${dirs.join(' / ')}`);

  const pages = getPages(bidId, false)!;
  const targets = evalTargets(d.rfp, pages);
  const raw = await review(bidId, d.rfp, draftForReviewer(pages), evidenceForReviewer(pages), targets, round, `round${round}`);
  const maxNo = d.weaknesses.reduce((m, w) => Math.max(m, Number(w.id.slice(2)) || 0), 0);
  const { results, weaknesses } = normalizeReview(raw, targets, round, new Set(pages.map((p) => p.id)), maxNo + 1);
  const prev = d.mockEval.filter((r) => r.round === last);
  const changes = results.map((r) => {
    const p = prev.find((x) => x.perspective === r.perspective && x.evalId === r.evalId);
    return { perspective: r.perspective, evalId: r.evalId, from: p?.grade ?? null, to: r.grade };
  });
  put(bidId, F.mockEval, [...d.mockEval, ...results]);
  put(bidId, F.weaknesses, [...d.weaknesses.map((w) => (toApply.some((t) => t.id === w.id) ? { ...w, appliedInRound: round } : w)), ...weaknesses]);
  const rounds = get<object[]>(bidId, '5_eval/rounds.json', []);
  put(bidId, '5_eval/rounds.json', [...rounds, { round, at: nowIso(), applied: toApply.map((w) => w.id), rewrittenPages: [...byPage.keys()], changes }]);
  put(bidId, F.commitments, await buildCommitments(bidId, d.rfp, pages));
  runRuleChecks(bidId);
  return { round, applied: toApply.map((w) => w.id), rewrittenPages: [...byPage.keys()], changes };
}

/** 등록된 다른 문서(예: 과거 제출본)를 같은 검수자로 평가한다 (BE-09 시험) */
export async function reviewSource(bidId: string, sourceId: string) {
  const d = getBidData(bidId);
  if (!d.rfp) throw new HttpError(409, '앞 단계 결과 없음 — RFP 분석서');
  const s = getSources(bidId).find((x) => x.id === sourceId);
  const ex = s && getExtraction(bidId, s.id);
  if (!s || !ex) throw new HttpError(404, '자료 또는 추출 결과 없음');
  const targets = evalTargets(d.rfp, null);
  const raw = await review(bidId, d.rfp, pagesAsText(ex), '', targets, 0, `source-${sourceId}`);
  const pageIds = new Set(ex.pages.map((p) => `p${p.page}`));
  const out = normalizeReview({ ...raw, weaknesses: raw.weaknesses.map((w) => ({ ...w, pageIds: w.pageIds.map((x) => (/^\d+$/.test(x) ? `p${x}` : x)) })) }, targets, 0, pageIds, 1);
  put(bidId, `5_eval/review_${sourceId}.json`, { source: s.fileName, at: nowIso(), ...out });
  return out;
}
