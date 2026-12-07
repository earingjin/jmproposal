/**
 * ① RFP 분석 (BE-03)
 * AI가 추출 결과에서 분석서를 만들고, 스크립트가 쪽수·인용·배점을 원문과 대조해 고친다.
 * 찾지 못한 항목은 "미추출"(null)로 두고 다른 사례의 값으로 채우지 않는다.
 */
import type { CheckItem, Condition, EvalItem, Intent, Mismatch, RfpAnalysis, Requirement } from '../../../web/src/types';
import { F, getSources, mergeChecks, patchBid, put } from '../store/bids';
import { ai, documentsForAi, getExtraction, S } from './common';
import type { Extraction } from '../extract/extract';
import { escapeRe, HttpError, norm } from '../util';

export const INTENT_QUESTIONS = ['왜 예산을 쓰는가', '어떤 문제를 푸는가', '왜 이 배점인가', '무엇이 새로 들어왔는가'] as const;

/** 규칙 검사가 쓰는 기준값의 표준 키. 값은 이 입찰의 RFP에서만 가져온다 */
export const STANDARD_CONDITIONS: { key: string; group: Condition['group']; item: string; hint: string }[] = [
  { key: 'C-EVAL', group: '제출 조건', item: '평가항목·배점표', hint: '평가항목과 배점이 적힌 표가 있으면 "있음"과 쪽수, 없으면 null' },
  { key: 'C-LEN', group: '제출 조건', item: '본문 분량', hint: '제안서 본문 쪽수 제한. numeric=쪽수, unit="쪽"' },
  { key: 'C-LEN-PENALTY', group: '제출 조건', item: '분량 초과 시', hint: '분량 초과 감점' },
  { key: 'C-FORMAT', group: '제출 조건', item: '작성·제출 형식', hint: '작성 형식(PPT/한글 등), 용지, 제출 파일 형식' },
  { key: 'C-MASK', group: '제출 조건', item: '성명 표기', hint: '투입인력 성명 표기 규칙(마스킹 등)' },
  { key: 'C-BANNED', group: '기준값', item: '금지 표현', hint: 'RFP가 금지하거나 불인정하는 표현 목록. match.keywords에 표현 하나씩(예: "∼할 수도 있다")' },
  { key: 'C-STAFF', group: '기준값', item: '상근 인원', hint: '상근 인력 최소 인원. numeric, unit="명", match={keywords:["상근"], unit:"명", compare:"gte"}' },
  { key: 'C-HOURS', group: '기준값', item: '비상주 인력 투입 시간', hint: '비상주 컨설턴트 등 시간 기준. numeric, unit="시간", match.compare="gte"' },
  { key: 'C-NEWBUDGET', group: '기준값', item: '신규사업 예산', hint: '신규사업(또는 제안사업) 예산 상한. numeric과 unit(원/천원/만원), match.compare="lte"' },
  { key: 'C-BUDGET', group: '기준값', item: '총 사업비', hint: '계약금액·사업예산 총액. numeric, unit, match.compare="lte"' },
  { key: 'C-PT-TIME', group: '기준값', item: '발표 시간 제한', hint: '발표 시간(분). 없으면 null' },
  { key: 'C-DEADLINE', group: '일정', item: '제안서 제출 마감일', hint: 'YYYY-MM-DD. 없으면 null' },
];

const pageRef = S.nul(S.int('원문 쪽수(PDF 쪽 번호). 찾지 못하면 null'));
const schema = S.obj({
  overview: S.arr(S.obj({ label: S.str(), value: S.nul(S.str()), page: pageRef }), '사업명, 발주기관, 용역기간, 계약금액, 계약방법, 과업수행장소, 사업 목적'),
  problems: S.arr(S.obj({ text: S.str(), page: pageRef }), '발주기관이 명시한 문제'),
  requirements: S.arr(
    S.obj({ text: S.str('요구 내용(한 문장)'), type: S.enum(['필수', '목표', '우대']), page: pageRef, quote: S.str('원문 그대로 인용') }),
    'RFP의 요구사항. 원문 등장 순서대로',
  ),
  evalTable: S.obj({
    found: S.bool(),
    items: S.arr(
      S.obj({
        key: S.str('표 안에서의 임시 키(예: T, T-Q, T-Q-1)'),
        parentKey: S.nul(S.str()),
        name: S.str(),
        points: S.num(),
        kind: S.enum(['기술', '계량', '비계량', '가격']),
        page: pageRef,
        criteria: S.arr(S.str()),
      }),
      '평가표의 항목을 표 순서대로. 상위 항목(합계 제외)도 포함',
    ),
  }),
  conditions: S.arr(
    S.obj({
      key: S.str('표준 키(C-LEN 등) 또는 그 밖의 조건은 C-X-<번호>'),
      group: S.enum(['제출 조건', '기준값', '일정', '참가자격']),
      item: S.str(),
      value: S.nul(S.str()),
      numeric: S.nul(S.num()),
      unit: S.nul(S.str()),
      page: pageRef,
      quote: S.nul(S.str('원문 인용')),
      note: S.nul(S.str()),
      match: S.nul(S.obj({ keywords: S.arr(S.str()), unit: S.str(), compare: S.enum(['gte', 'lte', 'eq']) })),
    }),
  ),
  intents: S.arr(S.obj({ question: S.enum([...INTENT_QUESTIONS]), interpretation: S.str('해석(사실이 아닌 판단임을 전제로)'), pages: S.arr(S.int()) })),
  changes: S.arr(S.obj({ item: S.str(), detail: S.str(), page: pageRef }), '전년 대비 변경(신규·강화된 내용)'),
  mismatches: S.arr(
    S.obj({
      item: S.str('예: 2024년 취업자 수'),
      context: S.str('본문에서 이 수치 앞에 오는 짧은 말(예: "2024년")'),
      values: S.arr(S.obj({ value: S.str('예: 258명'), sourceId: S.str('document id'), page: pageRef })),
    }),
    '서로 다른 문서에서 같은 대상의 수치가 다른 경우만',
  ),
});

type Raw = {
  overview: { label: string; value: string | null; page: number | null }[];
  problems: { text: string; page: number | null }[];
  requirements: { text: string; type: Requirement['type']; page: number | null; quote: string }[];
  evalTable: { found: boolean; items: { key: string; parentKey: string | null; name: string; points: number; kind: EvalItem['kind']; page: number | null; criteria: string[] }[] };
  conditions: (Omit<Condition, 'id' | 'numeric' | 'unit' | 'quote' | 'note' | 'match'> & { key: string; numeric: number | null; unit: string | null; quote: string | null; note: string | null; match: Condition['match'] | null })[];
  intents: Intent[];
  changes: { item: string; detail: string; page: number | null }[];
  mismatches: { item: string; context: string; values: { value: string; sourceId: string; page: number | null }[] }[];
};

const SYSTEM = `제안요청서(RFP)와 함께 등록된 자료를 읽고 RFP 분석서를 만든다.
- 모든 항목에 원문 쪽수(<page n="..."> 번호)를 붙인다. 찾지 못한 항목은 value/page를 null로 두고 note에 "미추출" 이유를 적는다.
- 인용(quote)은 원문 문장을 그대로 옮긴다. 요약하거나 바꾸지 않는다.
- 평가표가 자료에 없으면 evalTable.found=false, items=[]로 둔다. 다른 사업의 일반적인 배점으로 채우지 않는다.
- 기준값은 표준 키를 쓴다:
${STANDARD_CONDITIONS.map((c) => `  ${c.key} (${c.group}) ${c.item}: ${c.hint}`).join('\n')}
  참가자격은 C-ELIG-1, C-ELIG-2 …, 일정은 C-SCHED-1 …, 그 밖의 조건은 C-X-1 … 키를 쓴다.
- 발주 의도(intents)는 네 질문(${INTENT_QUESTIONS.join(' / ')})에 하나씩 답한다. 해석이며, 근거 쪽수를 붙인다.
- 수치 불일치(mismatches)는 RFP와 다른 문서(과거 제안서 등) 사이에서 같은 대상의 수치가 다른 경우만 적는다. 값마다 문서 id와 쪽수를 적는다.`;

/* ───────── 문서 간 수치 쌍 ───────── */
const pairSchema = S.obj({
  pairs: S.arr(
    S.obj({
      item: S.str('지표 이름(예: 취업자 수)'),
      period: S.str('시점(예: 2024년). 표의 열 머리글에서 읽는다'),
      rfp: S.obj({ value: S.str('RFP에 적힌 값(단위 포함, 원문 그대로)'), page: pageRef }),
      other: S.obj({ sourceId: S.str('다른 문서의 document id'), value: S.str('그 문서에 적힌 값(원문 그대로)'), page: pageRef }),
    }),
  ),
});
type Pair = { item: string; period: string; rfp: { value: string; page: number | null }; other: { sourceId: string; value: string; page: number | null } };
const PAIR_SYSTEM = `RFP와 다른 문서(과거 제안서 등)에 함께 나오는 실적·목표 수치를 짝지어 나열한다.
- 같은 지표(예: 취업자 수, 컨설팅 건수, 회원 수)의 같은 시점(연도) 값이 두 문서에 모두 있으면 한 쌍으로 적는다. 표의 열 머리글(연도)을 꼭 확인한다.
- 값이 같아 보여도 빠짐없이 적는다. 같은지 다른지는 판단하지 않는다(다른 프로그램이 비교한다).
- 값은 원문 표기 그대로, 쪽수는 <page n> 번호.`;

const numOf = (s: string) => {
  const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
/** "2024년", "'24년 실적" → "2024" (본문 검사 규칙의 앞말) */
const yearOf = (period: string) => {
  const y4 = period.match(/20\d{2}/)?.[0];
  if (y4) return y4;
  const y2 = period.match(/['‘’`]?(\d{2})\s*년/)?.[1];
  return y2 ? `20${y2}` : '';
};

/** 값 쌍 중 수치가 다른 것만 불일치로 (스크립트 판단) */
export function pairsToMismatches(pairs: Pair[], rfpId: string): Raw['mismatches'] {
  return pairs
    .filter((p) => {
      const a = numOf(p.rfp.value);
      const b = numOf(p.other.value);
      return a !== null && b !== null && a !== b;
    })
    .map((p) => ({ item: `${p.period} ${p.item}`, context: yearOf(p.period), values: [{ value: p.rfp.value, sourceId: rfpId, page: p.rfp.page }, { value: p.other.value, sourceId: p.other.sourceId, page: p.other.page }] }));
}

/* ───────── 원문 대조 ───────── */
function pageText(ex: Extraction, page: number) {
  const p = ex.pages.find((x) => x.page === page);
  if (!p) return '';
  return p.text + '\n' + p.tables.map((t) => t.map((r) => r.join(' ')).join('\n')).join('\n');
}
/** 인용을 원문에서 찾아 쪽수를 확정한다. 적힌 쪽에 없고 다른 쪽에 있으면 그 쪽으로 고친다 */
export function verifyPage(ex: Extraction | null, page: number | null, quote: string | null | undefined): { page: number | null; verified: boolean } {
  if (!ex) return { page, verified: false };
  if (page !== null && (page < 1 || page > ex.totalPages)) page = null;
  if (!quote) return { page, verified: page !== null };
  const q = norm(quote);
  const probes = q.length > 24 ? [q.slice(0, 24), q.slice(-24), q.slice(Math.floor(q.length / 2) - 12, Math.floor(q.length / 2) + 12)] : [q];
  const hit = (pg: number) => {
    const t = norm(pageText(ex, pg));
    return probes.some((p) => p.length >= 4 && t.includes(p));
  };
  if (page !== null && hit(page)) return { page, verified: true };
  for (const p of ex.pages) if (hit(p.page)) return { page: p.page, verified: true };
  return { page, verified: false };
}

/** 수치가 그 쪽 원문(본문·표)에 있는지 — 단위는 표에서 떨어져 있을 수 있어 숫자만 본다 */
export function verifyNumber(ex: Extraction | null, page: number | null, value: string): { page: number | null; verified: boolean } {
  const n = value.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0];
  if (!ex || !n) return { page, verified: false };
  const forms = [n, Number(n).toLocaleString('en-US')];
  const has = (pg: number) => {
    const toks = pageText(ex, pg).replace(/(\d),(\d)/g, '$1$2').split(/[^\d.]+/);
    return forms.some((f) => toks.includes(f.replace(/,/g, '')));
  };
  if (page !== null && has(page)) return { page, verified: true };
  return { page, verified: false };
}

const numStr = (n: number) => [String(n), n.toLocaleString('en-US')];

export async function runStage1(bidId: string): Promise<RfpAnalysis> {
  const sources = getSources(bidId);
  const rfpSrc = sources.find((s) => s.kind === 'RFP') ?? sources.find((s) => s.category === '필수');
  if (!rfpSrc) throw new HttpError(409, '필수 자료(RFP)가 없습니다');
  const rfpEx = getExtraction(bidId, rfpSrc.id);
  if (!rfpEx || !rfpEx.extractedPages) throw new Error(`RFP에서 글자를 추출하지 못했습니다 — ${rfpEx?.failed.map((f) => f.reason).join(', ') ?? '추출 결과 없음'}`);

  const docs = documentsForAi(bidId);
  const raw = await ai<Raw>(bidId, {
    task: 'stage1.rfp-analysis',
    system: SYSTEM,
    inputs: docs.used,
    prompt: `다음 자료로 RFP 분석서를 만든다. RFP 문서 id는 ${rfpSrc.id}이다.\n\n${docs.text}`,
    schema,
  });
  // 문서 간 수치 대조: AI는 "같은 지표·같은 시점"의 값 쌍만 찾고, 다른지는 스크립트가 판단한다 (P5)
  const others = sources.filter((s) => s.id !== rfpSrc.id && !s.priceOriginal && getExtraction(bidId, s.id)?.extractedPages);
  if (others.length) {
    const pairs = await ai<{ pairs: Pair[] }>(bidId, {
      task: 'stage1.number-pairs',
      system: PAIR_SYSTEM,
      inputs: docs.used,
      prompt: `RFP 문서 id는 ${rfpSrc.id}이다.

${docs.text}`,
      schema: pairSchema,
    });
    raw.mismatches = [...raw.mismatches, ...pairsToMismatches(pairs.pairs, rfpSrc.id)];
  }
  const analysis = postProcess(raw, rfpSrc.id, (sid) => getExtraction(bidId, sid), rfpEx);
  put(bidId, F.rfp, analysis);

  // 입찰 정보 보완(비어 있을 때만)
  const ov = (label: string) => analysis.overview.find((o) => o.label.includes(label))?.value ?? null;
  const deadline = analysis.conditions.find((c) => c.id === 'C-DEADLINE')?.value ?? null;
  patchBid(bidId, (b) => ({ ...b, client: b.client ?? ov('발주기관'), deadline: b.deadline ?? (deadline && /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : null) }));

  // 확인 필요: 수치 불일치, 미추출 기준값
  const checks: CheckItem[] = [
    ...analysis.mismatches.map((m) => ({
      id: `CHK-${m.id}`,
      kind: '수치 불일치' as const,
      content: `${m.item}: ${m.values.map((v) => `${v.value}(${v.source}${v.page ? ` p.${v.page}` : ''})`).join(' vs ')}`,
      reason: '문서 간 수치가 다릅니다. 본문에는 기준 값만 씁니다.',
      cardIds: [],
      pageIds: [],
      status: '미해결' as const,
    })),
    ...analysis.conditions
      .filter((c) => c.value === null && ['C-LEN', 'C-DEADLINE', 'C-PT-TIME', 'C-EVAL'].includes(c.id))
      .map((c) => ({ id: `CHK-${c.id}`, kind: '기타' as const, content: `${c.item} 미추출`, reason: c.note ?? '자료에서 찾지 못했습니다. 공고문 등으로 확인하세요.', cardIds: [], pageIds: [], status: '미해결' as const })),
  ];
  mergeChecks(bidId, checks, (c) => c.id.startsWith('CHK-MM') || /^CHK-C-/.test(c.id));
  return analysis;
}

export function postProcess(raw: Raw, rfpId: string, exOf: (sid: string) => Extraction | null, rfpEx: Extraction): RfpAnalysis {
  // 요구사항: 쪽 → 원문 순서로 정렬 후 R-01부터 번호를 매긴다 (두 번 분석해도 같은 ID 체계)
  const reqs = raw.requirements
    .map((r, i) => {
      const v = verifyPage(rfpEx, r.page, r.quote);
      return { ...r, page: v.page, verified: v.verified, i };
    })
    .sort((a, b) => (a.page ?? 9999) - (b.page ?? 9999) || a.i - b.i);
  const requirements: Requirement[] = reqs.map((r, i) => ({
    id: `R-${String(i + 1).padStart(2, '0')}`,
    text: r.text,
    type: r.type,
    page: r.page,
    quote: r.verified ? r.quote : `${r.quote} (원문 대조 실패 — 확인 필요)`,
  }));

  // 평가항목: 배점이 원문 해당 쪽에 실제로 있는지 대조. 없으면 버린다 (다른 사례의 배점이 들어오지 않게)
  const items = raw.evalTable.found ? raw.evalTable.items : [];
  const kept = items.filter((it) => {
    const pages = it.page ? [it.page] : rfpEx.pages.map((p) => p.page);
    return pages.some((pg) => {
      const t = pageText(rfpEx, pg).replace(/\s/g, '');
      return numStr(it.points).some((s) => t.includes(s)) && norm(pageText(rfpEx, pg)).includes(norm(it.name).slice(0, 4));
    });
  });
  const keyToId = new Map<string, string>();
  const childCount = new Map<string, number>();
  const evalItems: EvalItem[] = [];
  for (const it of kept) {
    const parentId = it.parentKey ? (keyToId.get(it.parentKey) ?? null) : null;
    const base = parentId ?? 'E';
    const n = (childCount.get(base) ?? 0) + 1;
    childCount.set(base, n);
    const id = parentId ? `${parentId}-${n}` : `E-${n}`;
    keyToId.set(it.key, id);
    evalItems.push({ id, name: it.name.replace(/^[ⅠⅡⅢⅣIVX\d.\s]+/, '').trim() || it.name, points: it.points, kind: it.kind, parentId, page: it.page, criteria: it.criteria });
  }

  // 조건·기준값: 표준 키가 빠지면 "미추출"로 채운다
  const conditions: Condition[] = [];
  const seen = new Set<string>();
  for (const c of raw.conditions) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    const v = c.value === null ? { page: null, verified: false } : verifyPage(rfpEx, c.page, c.quote);
    conditions.push({
      id: c.key,
      group: c.group,
      item: c.item,
      value: c.value,
      ...(c.numeric !== null && c.value !== null ? { numeric: c.numeric } : {}),
      ...(c.unit ? { unit: c.unit } : {}),
      page: c.value === null ? null : v.page,
      ...(c.quote ? { quote: c.quote } : {}),
      ...(c.value === null ? { note: c.note ?? '자료에서 찾지 못함 — 미추출' } : c.note ? { note: c.note } : {}),
      ...(c.match && c.value !== null ? { match: c.match } : {}),
    });
  }
  if (!evalItems.length) {
    const i = conditions.findIndex((c) => c.id === 'C-EVAL');
    const miss: Condition = { id: 'C-EVAL', group: '제출 조건', item: '평가항목·배점표', value: null, page: null, note: '평가표를 찾지 못함 — 배점 미추출' };
    if (i >= 0) conditions[i] = miss;
    else conditions.push(miss);
  }
  for (const sc of STANDARD_CONDITIONS) {
    if (!conditions.some((c) => c.id === sc.key)) conditions.push({ id: sc.key, group: sc.group, item: sc.item, value: null, page: null, note: '자료에서 찾지 못함 — 미추출' });
  }
  // 금지 표현: 목록이 비어 있으면 값에서 따옴표 안 표현을 뽑는다
  const banned = conditions.find((c) => c.id === 'C-BANNED');
  if (banned?.value && !banned.match?.keywords?.length) {
    const ks = [...banned.value.matchAll(/[“"']([^”"']+)[”"']/g)].map((m) => m[1]);
    if (ks.length) banned.match = { keywords: ks, unit: '', compare: 'eq' };
  }

  // 발주 의도: 네 질문 모두
  const intents: Intent[] = INTENT_QUESTIONS.map((q) => {
    const it = raw.intents.find((x) => x.question === q);
    return it ? { question: q, interpretation: it.interpretation, pages: it.pages.filter((p) => p >= 1 && p <= rfpEx.totalPages) } : { question: q, interpretation: '미추출 — 자료에서 근거를 찾지 못함', pages: [] };
  });

  // 수치 불일치: 값이 실제로 그 문서·쪽에 있는지 대조, 기준(RFP) 값과 다른 값을 찾는 정규식을 만든다
  const mismatches: Mismatch[] = [];
  const seenMm = new Set<string>();
  const numOfVal = (s: string) => s.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? s;
  for (const m of raw.mismatches) {
    const values = m.values
      .map((v) => {
        const ex = exOf(v.sourceId);
        const ver = verifyNumber(ex, v.page, v.value);
        return { value: v.value, source: ex?.fileName ?? v.sourceId, page: ver.verified ? ver.page : v.page, sourceId: v.sourceId, ok: ver.verified };
      })
      .filter((v) => v.ok);
    if (values.length < 2 || new Set(values.map((v) => norm(v.value))).size < 2) continue;
    // 같은 값 묶음(문서·쪽·값)이 이미 있으면 한 번만
    const sig = values.map((v) => `${v.sourceId}:${v.page}:${numOfVal(v.value)}`).sort().join('|');
    if (seenMm.has(sig)) continue;
    seenMm.add(sig);
    const ref = values.find((v) => v.sourceId === rfpId) ?? values[0];
    const others = values.filter((v) => norm(v.value) !== norm(ref.value)).map((v) => escapeRe(v.value.replace(/\s/g, '')));
    mismatches.push({
      id: `MM-${String(mismatches.length + 1).padStart(2, '0')}`,
      item: m.item,
      values: values.map(({ value, source, page }) => ({ value, source, page })),
      reference: ref.value,
      pattern: `${(yearOf(m.context) || m.context) ? escapeRe(yearOf(m.context) || m.context) + '[^.\\n]{0,30}' : ''}(${others.join('|')})`,
    });
  }

  return {
    overview: raw.overview.map((o) => ({ ...o, page: o.value === null ? null : o.page })),
    requirements,
    evalItems,
    conditions,
    intents,
    changes: raw.changes,
    mismatches,
    problems: raw.problems,
  };
}
