/**
 * 규칙 검사 (BE-08) — AI를 부르지 않는 결정론적 검사. 같은 입력이면 항상 같은 결과.
 * 기준값은 이 입찰의 RFP 분석서(1_rfp/analysis.json)에서만 가져온다. 기준값이 "미추출"이면 "검사 못 함".
 * 위반마다 항목, 기준값과 출처, 실제값, 위치(페이지)를 낸다.
 */
import type { Commitment, Condition, DraftPage, Presentation, ProfileCard, RfpAnalysis, RuleCheckResult } from '../../../web/src/types';
import { bannedRegexes, findQuantities, INTERNAL_PHRASES, toBase, visualText } from './text';
import { detectNames, knownNames } from '../security/protect';

export interface RuleInput {
  rfp: RfpAnalysis;
  pages: DraftPage[];
  cards: ProfileCard[];
  commitments?: Commitment[] | null;
  presentation?: Presentation | null;
}

const pageText = (p: DraftPage) => [p.headline, ...p.body.map((b) => b.text), visualText(p.visual)].join('\n');
const src = (c: Condition | undefined) => (c && c.value !== null ? { label: `RFP 분석서 · ${c.item}`, page: c.page } : null);
const fmtN = (n: number) => n.toLocaleString('ko-KR');
const CMP = { gte: (a: number, b: number) => a >= b, lte: (a: number, b: number) => a <= b, eq: (a: number, b: number) => a === b };
const CMP_LABEL = { gte: '이상', lte: '이하', eq: '' };

export function ruleChecks(input: RuleInput): RuleCheckResult[] {
  const { rfp, pages, cards } = input;
  const cond = (id: string) => rfp.conditions.find((c) => c.id === id);
  const out: RuleCheckResult[] = [];

  // 1. 분량
  const len = cond('C-LEN');
  if (len?.numeric != null && len.value !== null) {
    const over = pages.length > len.numeric;
    out.push({ id: 'RC-LEN', item: '분량', verdict: over ? '위반' : '통과', standard: `${len.numeric}쪽 이내`, standardSource: src(len), actual: `${pages.length}쪽`, pageIds: over ? pages.slice(len.numeric).map((p) => p.id) : [] });
  } else out.push({ id: 'RC-LEN', item: '분량', verdict: '검사 못 함', standard: null, standardSource: null, actual: `${pages.length}쪽 — 기준값 없음(미추출)`, pageIds: [] });

  // 2. 수량 기준 (인력·시간·예산 등): RFP 분석서가 match 규칙을 준 기준값마다
  const qtyConds = rfp.conditions.filter((c) => c.id !== 'C-BANNED' && c.id !== 'C-LEN' && (c.match || ['C-STAFF', 'C-HOURS', 'C-NEWBUDGET', 'C-BUDGET'].includes(c.id)));
  for (const c of qtyConds.sort((a, b) => a.id.localeCompare(b.id))) {
    const id = `RC-${c.id.replace(/^C-/, '')}`;
    if (c.value === null || c.numeric == null || !c.match) {
      out.push({ id, item: c.item, verdict: '검사 못 함', standard: null, standardSource: null, actual: '기준값 없음 — 검사 못 함', pageIds: [] });
      continue;
    }
    const std = toBase(c.numeric, c.unit ?? c.match.unit);
    const cmp = CMP[c.match.compare];
    const found: { page: string; value: number; raw: string }[] = [];
    for (const p of pages) for (const q of findQuantities(pageText(p), c.match.keywords, c.match.unit || c.unit || '')) found.push({ page: p.id, value: q.value, raw: q.raw });
    const bad = found.filter((f) => !cmp(f.value, std.v));
    out.push({
      id,
      item: c.item,
      verdict: bad.length ? '위반' : '통과',
      standard: `${c.value}${CMP_LABEL[c.match.compare] && !c.value.includes(CMP_LABEL[c.match.compare]) ? ` (${CMP_LABEL[c.match.compare]})` : ''}`,
      standardSource: src(c),
      actual: bad.length ? bad.map((b) => `${b.raw}(${b.page})`).join(', ') : found.length ? `${found.map((f) => f.raw).join(', ')} — 기준 충족` : '본문에 해당 수치 없음',
      pageIds: [...new Set(bad.map((b) => b.page))],
    });
  }

  // 3. 금지 표현
  const banned = cond('C-BANNED');
  const pats = bannedRegexes(banned);
  if (banned?.value && pats.length) {
    const hits: { page: string; label: string }[] = [];
    for (const p of pages) for (const pt of pats) if (pt.re.test(pageText(p))) hits.push({ page: p.id, label: pt.label });
    out.push({ id: 'RC-BANNED', item: '금지 표현', verdict: hits.length ? '위반' : '통과', standard: '0건', standardSource: src(banned), actual: hits.length ? `${hits.length}건 (${[...new Set(hits.map((h) => h.label))].join(', ')})` : '0건', pageIds: [...new Set(hits.map((h) => h.page))] });
  } else out.push({ id: 'RC-BANNED', item: '금지 표현', verdict: '검사 못 함', standard: null, standardSource: null, actual: '기준값 없음(미추출)', pageIds: [] });

  // 4. 성명 마스킹 — 프로필의 실명, "성명: 홍길동" 같은 표기
  const mask = cond('C-MASK');
  const names = knownNames(cards);
  const nameHits = pages.filter((p) => names.some((n) => pageText(p).includes(n)) || detectNames(pageText(p)).length);
  out.push({
    id: 'RC-MASK',
    item: '성명 마스킹',
    verdict: nameHits.length ? '위반' : '통과',
    standard: mask?.value ?? '실명 0건 (회사 규칙 BE-13)',
    standardSource: src(mask) ?? { label: 'PRD BE-13 (인력 성명 마스킹)', page: null },
    actual: `${nameHits.length}건`,
    pageIds: nameHits.map((p) => p.id),
  });

  // 5. 요구 ID 누락
  const linked = new Set(pages.flatMap((p) => p.reqIds));
  const unl = rfp.requirements.filter((r) => !linked.has(r.id));
  const must = unl.filter((r) => r.type === '필수');
  out.push({
    id: 'RC-REQ',
    item: '요구 ID 누락',
    verdict: unl.length ? '위반' : '통과',
    standard: `요구사항 ${rfp.requirements.length}건 전부 대응`,
    standardSource: { label: 'RFP 분석서 · 요구사항', page: null },
    actual: unl.length ? `누락 ${unl.length}건 (필수 ${must.length}건: ${unl.map((r) => r.id).join(', ')})` : '누락 0건',
    pageIds: [],
  });

  // 6. 수치 불일치 — RFP 기준과 다른 값을 본문에 쓴 곳
  const mm: { id: string; page: string }[] = [];
  for (const m of rfp.mismatches) {
    if (!m.pattern) continue;
    const re = new RegExp(m.pattern);
    for (const p of pages) if (re.test(pageText(p).replace(/(\d),(\d)/g, '$1$2').replace(/(\d)\s+(명|건|원)/g, '$1$2')) || re.test(pageText(p))) mm.push({ id: m.id, page: p.id });
  }
  out.push({
    id: 'RC-MISMATCH',
    item: '수치 불일치',
    verdict: mm.length ? '위반' : '통과',
    standard: rfp.mismatches.map((m) => `${m.item} ${m.reference ?? ''}`).join(', ') || '불일치 0건',
    standardSource: rfp.mismatches.length ? { label: 'RFP 분석서 · 수치 불일치', page: rfp.mismatches[0].values[0]?.page ?? null } : null,
    actual: mm.length ? `${mm.length}건 (RFP와 다른 값 사용)` : '0건',
    pageIds: [...new Set(mm.map((h) => h.page))],
  });

  // 7. 내부 문구 혼입
  const internal = pages.filter((p) => INTERNAL_PHRASES.some((w) => pageText(p).includes(w)));
  out.push({ id: 'RC-INTERNAL', item: '내부 문구 혼입', verdict: internal.length ? '위반' : '통과', standard: '0건', standardSource: { label: '제품 원칙 P3 (본문과 내부 메모 분리)', page: null }, actual: `${internal.length}건`, pageIds: internal.map((p) => p.id) });

  // 8. 약속 목록 검산
  if (input.commitments?.length) {
    const bad = input.commitments.filter((c) => c.checkOk === false);
    out.push({ id: 'RC-COMMIT', item: '약속 목록 검산', verdict: bad.length ? '위반' : '통과', standard: '합계·기준 일치', standardSource: { label: '약속 목록 (5_eval/commitments.json)', page: null }, actual: bad.length ? bad.map((b) => `${b.item}: ${b.check}`).join(' / ') : `${input.commitments.length}건 일치`, pageIds: [] });
  }

  // 9. 발표 시간
  if (input.presentation) {
    const pt = cond('C-PT-TIME');
    const total = input.presentation.sections.reduce((a, s) => a + s.minutes, 0);
    out.push({
      id: 'RC-PT',
      item: '발표 시간',
      verdict: pt?.numeric != null && pt.value !== null ? (total <= pt.numeric ? '통과' : '위반') : '검사 못 함',
      standard: pt?.value ?? null,
      standardSource: pt?.value ? src(pt) : null,
      actual: `${total}분${pt?.value ? '' : ' — 기준값 없음(미추출)'}`,
      pageIds: [],
    });
  }
  return out;
}

export { fmtN };
