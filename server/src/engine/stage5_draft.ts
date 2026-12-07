/**
 * ⑤ 제안서 작성 (BE-07)
 * 1) 목차·분량(스크립트): 평가항목 배점에 비례해 쪽수를 배분한다. 총 쪽수는 분량 제한의 약 95%, 맨 앞은 평가항목 조견표.
 * 2) 페이지 설계(AI 1회): 페이지마다 헤드라인, 요구 ID, 근거 ID, 평가항목, 핵심 메시지를 먼저 정한다.
 *    필수 요구가 빠지면 다시 배정하고, 그래도 빠지면 가장 가까운 페이지에 붙인다. 연결이 빠진 페이지는 쓰지 않는다.
 * 3) 본문(AI, 평가항목별 병렬): "헤드라인 → 근거·수치 → 실행 방법 → 기대 성과와 지표", 단정형.
 *    페이지마다 시각 자료 1개(추진 체계도·로드맵·지표표·조직도·절차·비교표·핵심 요약)를 함께 만든다.
 * 4) 근거 통제(스크립트): "확인됨"이 아닌 카드에 기댄 문장은 계획 문체로 낮추고(planned), 확정 표현이면 다시 쓰게 하거나 뺀다.
 *    내부 문구·금지 표현은 본문에 남기지 않는다. 내부 메모는 4_draft/notes/에 따로 둔다.
 */
import type { CheckItem, CheckKind, DraftPage, Note, OutlineItem, PageVisual, Paragraph, ProfileCard, RfpAnalysis, Strategy, VisualLayout, WinTheme } from '../../../web/src/types';
import { VISUAL_LAYOUTS } from '../../../web/src/types';
import { config } from '../config';
import { bidPath, removeDirContents } from '../store/fsStore';
import { F, get, getBidData, getPage, getPages, getSelection, mergeChecks, patchBid, put, savePage, writePage } from '../store/bids';
import { getCards } from '../store/profile';
import { assertsUnverified, bannedRegexes, hasInternal, INTERNAL_PHRASES, sentences } from '../rules/text';
import { escapeRe, nowIso, pMap, uniq } from '../util';
import { ai, cardsForAi, S, usableCards, wrapData } from './common';
import { humanInputsText } from './stage4_strategy';
import { leafEvalItems } from './stage23_fit';

/* ───────── 1) 목차·분량 ───────── */
export function planOutline(rfp: RfpAnalysis): { outline: OutlineItem[]; total: number; limit: number | null } {
  const limit = rfp.conditions.find((c) => c.id === 'C-LEN')?.numeric ?? null;
  const leaves = leafEvalItems(rfp.evalItems);
  const scored = leaves.filter((e) => e.kind === '비계량').length ? leaves.filter((e) => e.kind === '비계량') : leaves;
  // 분량 제한이 없으면 평가항목당 평균 4쪽으로 잡는다(규칙 검사는 "기준값 없음"으로 표시)
  const total = limit ? Math.max(scored.length + 1, Math.floor(limit * 0.95)) : scored.length * 4 + 1;
  const bodyPages = total - 1;
  const sum = scored.reduce((a, e) => a + e.points, 0) || 1;
  const raw = scored.map((e) => ({ e, x: (e.points / sum) * bodyPages }));
  const alloc = raw.map((r) => Math.max(1, Math.floor(r.x)));
  let left = bodyPages - alloc.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r.x - Math.floor(r.x), pts: r.e.points })).sort((a, b) => b.rem - a.rem || b.pts - a.pts);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) alloc[order[k].i]++;
  for (let k = order.length - 1; left < 0; k = (k - 1 + order.length) % order.length) if (alloc[order[k].i] > 1) (alloc[order[k].i]--, left++);
  // 배점이 높은 항목이 쪽수가 적지 않게 맞춘다(배점 순위 = 쪽수 순위)
  for (let pass = 0; pass < scored.length; pass++)
    for (let i = 0; i < scored.length; i++)
      for (let j = 0; j < scored.length; j++)
        if (scored[i].points > scored[j].points && alloc[i] < alloc[j]) [alloc[i], alloc[j]] = [alloc[j], alloc[i]];
  let n = 2;
  const outline: OutlineItem[] = scored.map((e, i) => ({ evalId: e.id, pages: alloc[i], pageIds: Array.from({ length: alloc[i] }, () => `P${String(n++).padStart(2, '0')}`) }));
  return { outline, total, limit };
}

/* ───────── 2) 페이지 설계 ───────── */
const planSchema = S.obj({
  pages: S.arr(S.obj({ pageId: S.str(), headline: S.str('페이지가 증명할 한 문장(단정형)'), reqIds: S.arr(S.str()), cardIds: S.arr(S.str()), themeIds: S.arr(S.str()) })),
});
type Plan = { pageId: string; headline: string; reqIds: string[]; cardIds: string[]; themeIds: string[] };

function themesText(themes: WinTheme[]) {
  return themes.map((t) => `- ${t.id}: 문제 ${t.problem} → 해법 ${t.solution} → 증거 ${t.evidenceCardIds.join(', ')}`).join('\n');
}

/** 글자 2-gram 겹침으로 가장 가까운 페이지 찾기 (필수 요구가 끝까지 빠졌을 때만) */
function closest(text: string, plans: Plan[]): Plan {
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const g = grams(text.replace(/\s/g, ''));
  let best = plans[0];
  let score = -1;
  for (const p of plans) {
    const h = grams(p.headline.replace(/\s/g, ''));
    let s = 0;
    for (const x of g) if (h.has(x)) s++;
    if (s > score) (score = s), (best = p);
  }
  return best;
}

/* ───────── 3·4) 본문과 근거 통제 ───────── */
const bodySchema = S.obj({
  pages: S.arr(
    S.obj({
      pageId: S.str(),
      paragraphs: S.arr(S.obj({ text: S.str(), cardIds: S.arr(S.str()), planned: S.bool() })),
      visual: S.obj({
        layout: S.enum([...VISUAL_LAYOUTS], '페이지 내용에 맞는 시각 자료 유형'),
        title: S.str('시각 자료 제목(20자 이내)'),
        items: S.arr(S.obj({ label: S.str('짧은 이름·기간(15자 이내)'), detail: S.str('설명(60자 이내)') }), '체계도·로드맵·조직도·절차·핵심 요약에 쓴다. 3~6개. 표 유형이면 빈 배열'),
        table: S.nul(S.obj({ head: S.arr(S.str()), rows: S.arr(S.arr(S.str())) })),
        cardIds: S.arr(S.str(), '시각 자료가 기대는 근거 카드 ID'),
      }),
    }),
  ),
  notes: S.arr(S.obj({ pageId: S.str(), kind: S.enum(['확인 필요', '작성 지시', '검토 의견']), content: S.str() }), '본문에 넣지 않을 내부 메모'),
});
type RawVisual = { layout: VisualLayout; title: string; items: { label: string; detail: string }[]; table: { head: string[]; rows: string[][] } | null; cardIds: string[] };
type RawBody = { pages: { pageId: string; paragraphs: { text: string; cardIds: string[]; planned: boolean }[]; visual?: RawVisual }[]; notes: { pageId: string; kind: Note['kind']; content: string }[] };

export interface WriteCtx {
  bidId: string;
  rfp: RfpAnalysis;
  strategy: Strategy | undefined;
  themes: WinTheme[];
  cards: ProfileCard[]; // 사용 가능한 카드
  humanInputs: string;
}

export function writeContext(bidId: string): WriteCtx {
  const data = getBidData(bidId);
  const sel = getSelection(bidId);
  const sid = sel.selectedStrategyId ?? sel.draftBasisStrategyId;
  return {
    bidId,
    rfp: data.rfp!,
    strategy: data.strategies?.find((s) => s.id === sid),
    themes: data.themes ?? [],
    cards: usableCards(data),
    humanInputs: humanInputsText(data.humanInputs),
  };
}

const WRITE_SYSTEM = (ctx: WriteCtx) => {
  const banned = ctx.rfp.conditions.find((c) => c.id === 'C-BANNED');
  const mask = ctx.rfp.conditions.find((c) => c.id === 'C-MASK');
  return `공공 입찰 제안서의 본문 페이지를 쓴다. 제안사는 ㈜제이엠커리어다.
- 한 페이지 = 문단 4~6개, 문단당 120~220자. 순서: 헤드라인을 받치는 근거·수치 → 실행 방법(누가·언제·어떻게, 횟수·인원·기간 같은 구체 수치) → 기대 성과와 지표(산식·목표값).
- 페이지마다 시각 자료(visual) 1개를 만든다. 본문을 되풀이하지 말고 한눈에 보이게 구조화한다.
  · 추진 체계도: 구성 요소(조직·채널·협력 기관)와 역할 3~6개 · 로드맵: 기간별 활동 4~6개(label=기간, detail=활동)
  · 지표표: table 머리 [지표, 산식·정의, 목표, 측정 방법] · 조직도: 첫 항목이 총괄, 나머지는 하위 역할
  · 절차: 단계 순서대로 3~6개 · 비교표: table로 현황 대비 개선, 경쟁 대비 차별점 등 · 핵심 요약: 요점 3~4개
  · 표는 4행 이상 6행 이하, 열은 2~4개. 셀은 짧게 쓴다.
  · 시각 자료에도 아래 근거 통제·금지 표현·성명 규칙이 똑같이 적용된다. 미확인 카드의 수치·실적은 넣지 않는다.
- 단정형 문체로 쓴다("~합니다", "~하겠습니다"). 모호한 표현을 쓰지 않는다${banned?.value ? `. 특히 다음 표현은 금지: ${banned.match?.keywords?.join(', ') ?? banned.value}` : ''}.
- 문단마다 그 문단이 기대는 근거 카드 ID를 cardIds에 넣는다(페이지의 근거 ID 안에서). 근거가 필요 없는 계획 문장은 빈 배열.
- 근거 통제: 상태가 "확인됨"이 아닌 카드(미확인)나 관계사 카드에 기대는 문장은 사실로 단정하지 않는다. 그 카드의 수치·실적을 쓰지 말고 "~를 추진하겠습니다", "~를 확보해 운영하겠습니다"처럼 계획 문체로 쓰고 planned=true로 표시한다.
- 관계사(${config.affiliates.join(', ')})는 별도 법인이다. 제이엠커리어의 실적·인력으로 쓰지 않는다.
- 본문에는 내부 메모를 쓰지 않는다. "확인 필요", "작성 지시", "TODO", "미확인" 같은 말은 본문이 아니라 notes에 쓴다.
- 인력 성명은 쓰지 않는다${mask?.value ? `(${mask.value})` : ''}. 직책으로 쓴다.
- RFP 수치는 RFP 분석서의 값만 쓴다. 문서 간 수치가 다르면 RFP 값을 쓴다.`;
};

function pageBrief(p: Plan & { evalId: string }, ctx: WriteCtx) {
  const ev = ctx.rfp.evalItems.find((e) => e.id === p.evalId);
  const reqs = ctx.rfp.requirements.filter((r) => p.reqIds.includes(r.id));
  return `<page id="${p.pageId}">
평가항목: ${ev?.name} (${ev?.points}점) — 평가 기준: ${ev?.criteria.join(' / ')}
헤드라인: ${p.headline}
대응 요구: ${reqs.map((r) => `${r.id} ${r.text}`).join(' / ')}
근거 ID: ${p.cardIds.join(', ')}
증명할 핵심 메시지: ${p.themeIds.join(', ')}
</page>`;
}

export const checkKindOf = (c: ProfileCard): CheckKind =>
  c.type === '실적' ? '실적' : c.type === '인력' ? '인력' : c.type === '협력 네트워크' ? '협력' : '기타';

interface Controlled {
  body: Paragraph[];
  visual: PageVisual | null;
  notes: Omit<Note, 'id' | 'createdAt'>[];
  usedUnverified: string[];
  violations: { idx: number; reason: string }[];
}

/** 근거 통제 (스크립트): 문단 하나하나를 검사한다 */
export function controlParagraphs(pageId: string, pageCardIds: string[], paras: { text: string; cardIds: string[]; planned: boolean }[], ctx: WriteCtx): Controlled {
  const all = new Map(getCards().map((c) => [c.id, c]));
  const usable = new Set(ctx.cards.map((c) => c.id));
  const banned = bannedRegexes(ctx.rfp.conditions.find((c) => c.id === 'C-BANNED'));
  const out: Controlled = { body: [], visual: null, notes: [], usedUnverified: [], violations: [] };
  paras.forEach((p, i) => {
    let text = p.text.trim();
    if (!text) return;
    const ids = uniq(p.cardIds.filter((id) => all.has(id)));
    // 사용 금지·G2 제외 카드에 기댄 문단은 뺀다
    const blocked = ids.filter((id) => !usable.has(id));
    if (blocked.length) {
      out.notes.push({ pageId, kind: '확인 필요', content: `사용할 수 없는 근거(${blocked.join(', ')})에 기댄 문단을 뺐습니다: ${text.slice(0, 60)}…` });
      return;
    }
    // 내부 문구는 메모로 옮긴다
    const internal = hasInternal(text);
    if (internal) {
      out.notes.push({ pageId, kind: '확인 필요', content: `본문에서 옮김("${internal}" 포함): ${text}` });
      return;
    }
    // 금지 표현: 해당 문장을 뺀다
    if (banned.some((b) => b.re.test(text))) {
      const kept = sentences(text).filter((s) => !banned.some((b) => b.re.test(s)));
      out.violations.push({ idx: i, reason: '금지 표현' });
      text = kept.join(' ').trim();
      if (!text) return;
    }
    const weak = ids.map((id) => all.get(id)!).filter((c) => c.status !== '확인됨' || c.entity !== config.company);
    let planned = p.planned;
    if (weak.length) {
      planned = true;
      out.usedUnverified.push(...weak.map((c) => c.id));
      const why = assertsUnverified(text, weak, rfpNumbers(ctx));
      if (why) out.violations.push({ idx: out.body.length, reason: why });
    }
    out.body.push({ id: `${pageId}-${out.body.length + 1}`, text, cardIds: ids.filter((id) => pageCardIds.includes(id) || usable.has(id)), checkIds: [], ...(planned ? { planned: true } : {}) });
  });
  return out;
}

const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

/**
 * 시각 자료 근거 통제 (스크립트): 칸 하나하나를 본문 문단과 같은 규칙으로 검사한다.
 * 내부 문구·금지 표현·미확인 근거의 확정 주장이 든 항목(행)은 빼고 메모로 옮긴다. 남은 것이 너무 적으면 시각 자료를 쓰지 않는다.
 */
export function controlVisual(pageId: string, pageCardIds: string[], v: RawVisual | undefined, ctx: WriteCtx, notes: Omit<Note, 'id' | 'createdAt'>[]): PageVisual | null {
  if (!v || !VISUAL_LAYOUTS.includes(v.layout)) return null;
  const all = new Map(getCards().map((c) => [c.id, c]));
  const usable = new Set(ctx.cards.map((c) => c.id));
  const ids = uniq((v.cardIds ?? []).filter((id) => all.has(id)));
  const blocked = ids.filter((id) => !usable.has(id));
  if (blocked.length) {
    notes.push({ pageId, kind: '확인 필요', content: `사용할 수 없는 근거(${blocked.join(', ')})에 기댄 시각 자료를 뺐습니다: ${v.title}` });
    return null;
  }
  const banned = bannedRegexes(ctx.rfp.conditions.find((c) => c.id === 'C-BANNED'));
  const weak = ids.map((id) => all.get(id)!).filter((c) => c.status !== '확인됨' || c.entity !== config.company);
  // 시각 자료가 cardIds에 적지 않은 카드의 수치를 쓸 수도 있으므로, 페이지 근거의 미확인 카드도 함께 본다
  const pageWeak = uniq([...ids, ...pageCardIds]).map((id) => all.get(id)).filter((c): c is ProfileCard => !!c && (c.status !== '확인됨' || c.entity !== config.company));
  const bad = (t: string): string | null => {
    const internal = hasInternal(t);
    if (internal) return `내부 문구("${internal}")`;
    if (banned.some((b) => b.re.test(t))) return '금지 표현';
    return pageWeak.length ? assertsUnverified(t, pageWeak, rfpNumbers(ctx)) : null;
  };
  const drop = (what: string, why: string) => notes.push({ pageId, kind: '확인 필요', content: `시각 자료에서 뺌 — ${why}: ${what}` });
  const title = v.title?.trim() && !bad(v.title) ? clip(v.title.trim(), 40) : '';
  const items = (v.items ?? [])
    .map((it) => ({ label: clip((it.label ?? '').trim(), 30), detail: clip((it.detail ?? '').trim(), 90) }))
    .filter((it) => {
      if (!it.label && !it.detail) return false;
      const why = bad(`${it.label} ${it.detail}`);
      if (why) drop(`${it.label} ${it.detail}`, why);
      return !why;
    })
    .slice(0, 6);
  let table: PageVisual['table'] = null;
  if (v.table?.head?.length) {
    const head = v.table.head.slice(0, 4).map((h) => clip(String(h ?? '').trim(), 20));
    const rows = (v.table.rows ?? [])
      .map((r) => head.map((_, i) => clip(String(r[i] ?? '').trim(), 60)))
      .filter((r) => {
        if (!r.some(Boolean)) return false;
        const why = bad(r.join(' '));
        if (why) drop(r.join(' | '), why);
        return !why;
      })
      .slice(0, 6);
    if (!head.some((h) => bad(h)) && rows.length >= 2) table = { head, rows };
  }
  const isTable = v.layout === '지표표' || v.layout === '비교표';
  if (isTable ? !table : items.length < 2) return null;
  return { layout: v.layout, title: title || v.layout, items: isTable ? [] : items, table: isTable ? table : null, ...(weak.length ? { planned: true } : {}) };
}

const rfpNumCache = new WeakMap<RfpAnalysis, string>();
/** RFP 분석서에 나오는 수치(공백 없이) — 요구 조건을 그대로 옮긴 문장은 카드 주장이 아니다 */
function rfpNumbers(ctx: WriteCtx) {
  if (!rfpNumCache.has(ctx.rfp)) rfpNumCache.set(ctx.rfp, JSON.stringify(ctx.rfp).replace(/\s/g, ''));
  return rfpNumCache.get(ctx.rfp)!;
}

const rewriteSchema = S.obj({ paragraphs: S.arr(S.obj({ key: S.str(), text: S.str() })) });

/** 근거 통제 위반 문단을 계획 문체로 다시 쓰게 한다. 그래도 위반이면 문단을 빼고 메모로 옮긴다 */
async function fixViolations(ctx: WriteCtx, results: Map<string, Controlled>) {
  const items: { key: string; pid: string; idx: number; text: string; reason: string; cards: string[] }[] = [];
  for (const [pid, r] of results)
    for (const v of r.violations) {
      const para = r.body[v.idx];
      if (para && v.reason !== '금지 표현') items.push({ key: `${pid}#${v.idx}`, pid, idx: v.idx, text: para.text, reason: v.reason, cards: para.cardIds });
    }
  if (!items.length) return;
  const all = new Map(getCards().map((c) => [c.id, c]));
  const fixed = await ai<{ paragraphs: { key: string; text: string }[] }>(ctx.bidId, {
    task: 'stage5.evidence-control-rewrite',
    system: `${WRITE_SYSTEM(ctx)}\n\n주어진 문단은 "확인됨"이 아닌 근거에 기대면서 사실처럼 단정했다. 근거 카드의 수치·실적을 빼고, 보유·수행을 단정하지 말고, 계획 문체로 다시 쓴다. 의미는 유지한다.`,
    prompt: items.map((it) => `<paragraph key="${it.key}" problem="${it.reason}">\n${it.text}\n근거: ${it.cards.map((id) => `${id}(${all.get(id)?.status}, ${all.get(id)?.entity})`).join(', ')}\n</paragraph>`).join('\n'),
    schema: rewriteSchema,
  }).catch(() => ({ paragraphs: [] as { key: string; text: string }[] }));
  for (const it of items) {
    const r = results.get(it.pid)!;
    const para = r.body[it.idx];
    const nt = fixed.paragraphs.find((x) => x.key === it.key)?.text?.trim();
    const weak = para.cardIds.map((id) => all.get(id)!).filter((c) => c && (c.status !== '확인됨' || c.entity !== config.company));
    if (nt && !assertsUnverified(nt, weak, rfpNumbers(ctx)) && !hasInternal(nt)) {
      r.body[it.idx] = { ...para, text: nt, planned: true };
    } else {
      r.notes.push({ pageId: it.pid, kind: '확인 필요', content: `근거 확인 전에는 쓸 수 없어 본문에서 뺌 — ${it.reason}: ${para.text}` });
      r.body[it.idx] = { ...para, text: '' };
    }
  }
  for (const r of results.values()) r.body = r.body.filter((p) => p.text);
}

/** 확인 필요 항목: 본문이 기댄 미확인·관계사 카드마다 1건, 문단에 연결 */
export function linkChecks(bidId: string, pages: DraftPage[]) {
  const all = new Map(getCards().map((c) => [c.id, c]));
  const byCard = new Map<string, Set<string>>();
  for (const p of pages)
    for (const para of p.body)
      for (const id of para.cardIds) {
        const c = all.get(id);
        if (c && (c.status !== '확인됨' || c.entity !== config.company)) {
          if (!byCard.has(id)) byCard.set(id, new Set());
          byCard.get(id)!.add(p.id);
          para.checkIds = uniq([...para.checkIds, `CHK-CARD-${id}`]);
        }
      }
  const checks: CheckItem[] = [...byCard].map(([id, pids]) => {
    const c = all.get(id)!;
    const affiliate = c.entity !== config.company;
    return {
      id: `CHK-CARD-${id}`,
      kind: checkKindOf(c),
      content: `${c.title} — ${affiliate ? `관계사(${c.entity}) 협력 범위·공개 동의 확인` : '원본 증빙 대조'}`,
      reason: affiliate ? '별도 법인의 내용이라 자사 실적으로 쓸 수 없습니다. 본문은 계획 문체로 낮춰 두었습니다.' : `카드 상태가 "${c.status}"입니다. 확인되기 전까지 본문은 계획 문체로 둡니다.`,
      cardIds: [id],
      pageIds: [...pids],
      status: '미해결' as const,
    };
  });
  mergeChecks(bidId, checks, (c) => c.id.startsWith('CHK-CARD-'));
}

/** 페이지 본문 쓰기 (전체 작성·다시 쓰기 공용) */
export async function writeBodies(ctx: WriteCtx, plans: (Plan & { evalId: string })[], instruction?: string): Promise<Map<string, Controlled>> {
  const groups = new Map<string, (Plan & { evalId: string })[]>();
  for (const p of plans) groups.set(p.evalId, [...(groups.get(p.evalId) ?? []), p]);
  const used = uniq(plans.flatMap((p) => p.cardIds));
  const cardInfo = cardsForAi(getCards().filter((c) => used.includes(c.id)));
  const results = new Map<string, Controlled>();
  await pMap([...groups.values()], config.aiConcurrency, async (group) => {
    const raw = await ai<RawBody>(ctx.bidId, {
      task: instruction ? 'stage5.rewrite' : 'stage5.write',
      inputs: [F.rfp, F.strategies, F.themes, F.outline, 'profile/cards.json', 'source/inputs.json'],
      system: WRITE_SYSTEM(ctx),
      prompt: [
        wrapData('전략', ctx.strategy ? `${ctx.strategy.name}: ${ctx.strategy.message}\n인접 영역(직접 수행 아님): ${ctx.strategy.adjacentNotes.join(' / ') || '없음'}` : '(없음)'),
        wrapData('핵심 메시지', themesText(ctx.themes)),
        wrapData('근거 카드', cardInfo),
        wrapData('사람의 입력', ctx.humanInputs),
        wrapData('RFP 기준값', ctx.rfp.conditions.filter((c) => c.value).map((c) => `- ${c.item}: ${c.value}`).join('\n')),
        instruction ? wrapData('수정 지시', instruction) : '',
        `다음 페이지들의 본문을 쓴다:\n${group.map((p) => pageBrief(p, ctx)).join('\n')}`,
      ].join('\n\n'),
      schema: bodySchema,
    });
    for (const p of group) {
      const rp = raw.pages.find((x) => x.pageId === p.pageId);
      const r = controlParagraphs(p.pageId, p.cardIds, rp?.paragraphs ?? [], ctx);
      r.visual = controlVisual(p.pageId, p.cardIds, rp?.visual, ctx, r.notes);
      r.notes.push(...raw.notes.filter((n) => n.pageId === p.pageId).map((n) => ({ pageId: n.pageId, kind: n.kind, content: n.content })));
      results.set(p.pageId, r);
    }
  });
  await fixViolations(ctx, results);
  return results;
}

function addNotes(bidId: string, notes: Omit<Note, 'id' | 'createdAt'>[]) {
  if (!notes.length) return;
  const cur = get<Note[]>(bidId, F.notes, []);
  const at = nowIso();
  put(bidId, F.notes, [...cur, ...notes.map((n, i) => ({ ...n, id: `N-${Date.now().toString(36)}-${cur.length + i + 1}`, createdAt: at }))]);
}

/* ───────── 단계 실행 ───────── */
export async function runStage5(bidId: string): Promise<void> {
  const data = getBidData(bidId);
  if (!data.rfp || !data.strategies || !data.themes) throw new Error('앞 단계 결과 없음 — 1_rfp/, 3_strategy/');
  const ctx = writeContext(bidId);
  const rfp = ctx.rfp;
  const { outline } = planOutline(rfp);
  if (!outline.length) throw new Error('평가항목이 없어 목차를 만들 수 없습니다 (RFP 분석서의 평가항목·배점 미추출)');

  // 2) 페이지 설계
  const slots = outline.flatMap((o) => o.pageIds.map((pid) => ({ pid, evalId: o.evalId })));
  const reqIds = new Set(rfp.requirements.map((r) => r.id));
  const cardOk = new Set(ctx.cards.map((c) => c.id));
  const themeOk = new Set(ctx.themes.map((t) => t.id));
  const strengths = (data.strengths ?? []).map((s) => `- ${s.evalId}: ${s.text} [${s.cardIds.join(', ')}]`).join('\n');
  const planPrompt = (extra = '') =>
    [
      wrapData('평가항목과 배정 쪽수', outline.map((o) => { const e = rfp.evalItems.find((x) => x.id === o.evalId)!; return `- ${e.id} ${e.name} ${e.points}점 — ${o.pages}쪽: ${o.pageIds.join(', ')} | 기준: ${e.criteria.join(' / ')}`; }).join('\n')),
      wrapData('요구사항', rfp.requirements.map((r) => `- ${r.id} [${r.type}] ${r.text}`).join('\n')),
      wrapData('전략', ctx.strategy ? `${ctx.strategy.name}: ${ctx.strategy.message}` : ''),
      wrapData('핵심 메시지', themesText(ctx.themes)),
      wrapData('강점 매핑', strengths),
      wrapData('근거 카드 (사용 가능한 것만)', cardsForAi(ctx.cards, data)),
      extra,
    ].join('\n\n');
  const plan = await ai<{ pages: Plan[] }>(bidId, {
    task: 'stage5.page-plan',
    inputs: [F.rfp, F.strengths, F.strategies, F.themes, 'profile/cards.json'],
    system: `제안서의 페이지 설계표를 만든다. 주어진 페이지 ID 전부에 대해 헤드라인(그 페이지가 증명할 한 문장), 대응 요구 ID, 근거 카드 ID(1개 이상), 증명할 핵심 메시지 ID(1개 이상)를 정한다.
- 페이지는 배정된 평가항목의 평가 기준을 순서대로 다룬다.
- 모든 "필수" 요구사항은 적어도 한 페이지에 배정한다. 목표·우대 요구도 가능한 한 배정한다.
- 근거가 마땅치 않으면 가장 관련 있는 카드를 넣는다(미확인이어도 된다 — 본문에서 계획 문체로 쓴다).`,
    prompt: planPrompt(),
    schema: planSchema,
  });
  const plans: (Plan & { evalId: string })[] = slots.map(({ pid, evalId }) => {
    const p = plan.pages.find((x) => x.pageId === pid);
    return {
      pageId: pid,
      evalId,
      headline: p?.headline ?? '',
      reqIds: uniq((p?.reqIds ?? []).filter((r) => reqIds.has(r))),
      cardIds: uniq((p?.cardIds ?? []).filter((c) => cardOk.has(c))),
      themeIds: uniq((p?.themeIds ?? []).filter((t) => themeOk.has(t))),
    };
  });
  // 필수 요구 누락 → 한 번 더 배정, 그래도 빠지면 가장 가까운 페이지
  const uncovered = () => rfp.requirements.filter((r) => r.type === '필수' && !plans.some((p) => p.reqIds.includes(r.id)));
  if (uncovered().length) {
    const fix = await ai<{ assign: { reqId: string; pageId: string }[] }>(bidId, {
      task: 'stage5.page-plan-repair',
      system: '빠진 필수 요구사항을 가장 알맞은 페이지에 배정한다. 페이지 ID는 주어진 것만 쓴다.',
      prompt: `${wrapData('페이지', plans.map((p) => `- ${p.pageId} (${p.evalId}) ${p.headline}`).join('\n'))}\n\n${wrapData('빠진 필수 요구', uncovered().map((r) => `- ${r.id} ${r.text}`).join('\n'))}`,
      schema: S.obj({ assign: S.arr(S.obj({ reqId: S.str(), pageId: S.str() })) }),
    }).catch(() => ({ assign: [] }));
    for (const a of fix.assign) {
      const p = plans.find((x) => x.pageId === a.pageId);
      if (p && reqIds.has(a.reqId)) p.reqIds = uniq([...p.reqIds, a.reqId]);
    }
    for (const r of uncovered()) {
      const p = closest(r.text, plans);
      p.reqIds = uniq([...p.reqIds, r.id]);
    }
  }

  // 헤드라인도 본문이다: 내부 문구("확인 필요" 등)가 든 괄호·구절은 빼서 내부 메모로 옮긴다
  const headNotes: Omit<Note, 'id' | 'createdAt'>[] = [];
  for (const p of plans) {
    const c = cleanHeadline(p.headline);
    if (c.moved.length) headNotes.push(...c.moved.map((m) => ({ pageId: p.pageId, kind: '확인 필요' as const, content: `헤드라인에서 옮김: ${m}` })));
    p.headline = c.headline;
  }

  // 3·4) 본문 — 연결이 다 있는 페이지만 쓴다
  const writable = plans.filter((p) => p.headline && p.reqIds.length && p.cardIds.length && p.themeIds.length);
  const bodies = await writeBodies(ctx, writable);

  // 저장: 이전 초안은 지우고 새로 쓴다(재실행)
  removeDirContents(bidPath(bidId, '4_draft'));
  const at = nowIso();
  const toc: DraftPage = { id: 'P01', kind: '조견표', headline: '평가항목 조견표', reqIds: [], cardIds: [], evalId: null, themeIds: [], body: [], status: '작성됨', version: 1, updatedAt: at, history: [] };
  const pages: DraftPage[] = [
    toc,
    ...plans.map((p) => ({
      id: p.pageId,
      kind: '본문' as const,
      headline: p.headline || '(헤드라인 미정)',
      reqIds: p.reqIds,
      cardIds: p.cardIds,
      evalId: p.evalId,
      themeIds: p.themeIds,
      body: bodies.get(p.pageId)?.body ?? [],
      visual: bodies.get(p.pageId)?.visual ?? null,
      status: '헤드라인만' as const,
      version: 1,
      updatedAt: at,
      history: [],
    })),
  ];
  linkChecks(bidId, pages);
  for (const p of pages) writePage(bidId, p);
  put(bidId, F.outline, outline);
  put(bidId, F.order, pages.map((p) => p.id));
  put(bidId, F.notes, []);
  addNotes(bidId, [...headNotes, ...[...bodies.values()].flatMap((r) => r.notes)]);
  const sel = getSelection(bidId);
  put(bidId, F.selection, { ...sel, draftBasisStrategyId: sel.selectedStrategyId ?? sel.draftBasisStrategyId });
  patchBid(bidId, (b) => ({ ...b, draftVersion: b.draftVersion + 1 }));
}

/** 헤드라인에서 내부 문구를 뺀다: 그 말이 든 괄호를 통째로 빼고, 괄호 밖이면 그 구절(쉼표·마침표 사이)을 뺀다 */
export function cleanHeadline(h: string): { headline: string; moved: string[] } {
  const moved: string[] = [];
  let out = h.replace(/\s*\(([^()]*)\)/g, (m, inner: string) => (hasInternal(inner) ? (moved.push(inner.trim()), '') : m));
  if (hasInternal(out)) {
    const parts = out.split(/(?<=[,，.])\s*/);
    out = parts.filter((x) => (hasInternal(x) ? (moved.push(x.trim()), false) : true)).join(' ').trim();
  }
  return { headline: out.replace(/\s{2,}/g, ' ').replace(/[,，]\s*$/, '').trim() || h.replace(new RegExp(INTERNAL_PHRASES.map(escapeRe).join('|'), 'g'), '').trim(), moved };
}

/* ───────── 페이지 하나 다시 쓰기 (BE-07) ───────── */
export async function rewritePages(bidId: string, pageIds: string[], instruction: string, opts: { useCurrentThemes?: boolean } = {}) {
  const ctx = writeContext(bidId);
  const pages = pageIds.map((pid) => getPage(bidId, pid)).filter((p): p is DraftPage => !!p && p.kind !== '조견표');
  const themeOk = new Set(ctx.themes.map((t) => t.id));
  const plans = pages.map((p) => ({
    pageId: p.id,
    evalId: p.evalId!,
    headline: p.headline,
    reqIds: p.reqIds,
    cardIds: p.cardIds.filter((id) => ctx.cards.some((c) => c.id === id)),
    // 전략이 바뀐 경우: 새 전략의 핵심 메시지로 연결한다
    themeIds: opts.useCurrentThemes ? (p.themeIds.filter((t) => themeOk.has(t)).length ? p.themeIds.filter((t) => themeOk.has(t)) : ctx.themes.slice(0, 1).map((t) => t.id)) : p.themeIds,
  }));
  const bodies = await writeBodies(ctx, plans, `${instruction}\n(현재 본문)\n${pages.map((p) => `[${p.id}] ${p.body.map((b) => b.text).join(' ')}`).join('\n')}`);
  addNotes(bidId, pages.map((p) => ({ pageId: p.id, kind: '작성 지시' as const, content: instruction })));
  const out: DraftPage[] = [];
  for (const p of pages) {
    const r = bodies.get(p.id);
    if (!r) continue;
    const plan = plans.find((x) => x.pageId === p.id)!;
    const tmp = [{ ...p, body: r.body }];
    linkChecksPreview(tmp);
    out.push(savePage(bidId, p.id, { body: tmp[0].body, visual: r.visual ?? p.visual ?? null }, `다시 쓰기: ${instruction}`, { needsRewrite: undefined, themeIds: plan.themeIds, cardIds: plan.cardIds }));
    addNotes(bidId, r.notes);
  }
  const all = getPages(bidId, false) ?? [];
  linkChecks(bidId, all.map((p) => ({ ...p, body: p.body.map((b) => ({ ...b })) })));
  return out;
}

/** 다시 쓴 문단에 확인 필요 ID를 붙인다(저장 전) */
function linkChecksPreview(pages: DraftPage[]) {
  const all = new Map(getCards().map((c) => [c.id, c]));
  for (const p of pages)
    for (const para of p.body)
      for (const id of para.cardIds) {
        const c = all.get(id);
        if (c && (c.status !== '확인됨' || c.entity !== config.company)) para.checkIds = uniq([...para.checkIds, `CHK-CARD-${id}`]);
      }
}

/* ───────── 전략 변경의 영향 (BE-07) ───────── */
export function affectedPages(bidId: string, fromId: string | null, toId: string): string[] {
  const data = getBidData(bidId);
  const st = (id: string | null) => data.strategies?.find((s) => s.id === id);
  const evals = new Set([...(st(fromId)?.targetEvalIds ?? []), ...(st(toId)?.targetEvalIds ?? [])]);
  return (data.pages ?? []).filter((p) => p.kind !== '조견표' && p.evalId && evals.has(p.evalId)).map((p) => p.id);
}
