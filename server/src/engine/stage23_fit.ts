/**
 * ② 사업영역 매칭과 ③ 특장점 도출 (BE-05)
 * - 근거 카드는 "사용 금지"와 G2 "제외"를 빼고 준다. 결과에 남은 카드 ID도 스크립트가 다시 거른다.
 * - 참가자격의 근거 카드가 "확인됨"이 아니면 "충족"이 아니라 "확인 필요"로 낮춘다.
 * - 평가항목마다 강점은 근거 카드가 있는 것만, 최대 3개.
 */
import type { CheckItem, EvalItem, FitSummary, RfpAnalysis, Strength } from '../../../web/src/types';
import { F, get, getBidData, mergeChecks, put } from '../store/bids';
import { getAreas, getCards } from '../store/profile';
import { ai, cardsForAi, S, usableCards, wrapData } from './common';
import { uniq } from '../util';
import { config } from '../config';

export const leafEvalItems = (items: EvalItem[]) => items.filter((e) => e.kind !== '가격' && !items.some((c) => c.parentId === e.id));

export function rfpForAi(rfp: RfpAnalysis, opts: { requirements?: boolean } = {}) {
  const lines = [
    '[사업 개요]',
    ...rfp.overview.map((o) => `- ${o.label}: ${o.value ?? '미추출'}`),
    '[발주기관이 명시한 문제]',
    ...rfp.problems.map((p) => `- ${p.text} (p.${p.page ?? '?'})`),
    '[평가항목 — ID, 이름, 배점, 구분, 평가 기준]',
    ...rfp.evalItems.map((e) => `- ${e.id}${e.parentId ? ` (상위 ${e.parentId})` : ''} ${e.name} ${e.points}점 [${e.kind}] ${e.criteria.join(' / ')}`),
    '[참가자격·기준값·제출 조건]',
    ...rfp.conditions.map((c) => `- ${c.id} [${c.group}] ${c.item}: ${c.value ?? '미추출'}${c.page ? ` (p.${c.page})` : ''}`),
    '[발주 의도 — 해석]',
    ...rfp.intents.map((i) => `- ${i.question}: ${i.interpretation}`),
    '[전년 대비 변경]',
    ...rfp.changes.map((c) => `- ${c.item}: ${c.detail}`),
  ];
  if (opts.requirements !== false) lines.push('[요구사항 — ID, 구분, 내용]', ...rfp.requirements.map((r) => `- ${r.id} [${r.type}] ${r.text}`));
  return lines.join('\n');
}

/* ───────── ② 적합도 ───────── */
const fitSchema = S.obj({
  eligibility: S.arr(S.obj({ conditionId: S.str('참가자격 조건 ID (C-ELIG-…)'), item: S.str(), verdict: S.enum(['충족', '확인 필요', '미충족']), cardIds: S.arr(S.str()), note: S.str() })),
  directAreas: S.arr(S.obj({ area: S.str('사업영역 이름(프로필의 영역명 그대로)'), reason: S.str(), cardIds: S.arr(S.str()) })),
  adjacentAreas: S.arr(S.obj({ area: S.str(), use: S.str('어떻게 옮겨 쓰는가 — 직접 수행이 아님'), cardIds: S.arr(S.str()) })),
  gaps: S.arr(S.obj({ text: S.str('대응 근거가 없는 요구'), reqIds: S.arr(S.str()) })),
  risks: S.arr(S.obj({ text: S.str(), level: S.enum(['높음', '중간', '낮음']) })),
  evalVerdicts: S.arr(S.obj({ evalId: S.str(), verdict: S.enum(['고득점 가능', '집중 보완', '감점 위험', '확인 필요']), reason: S.str() })),
});
type RawFit = Omit<FitSummary, 'eligibility'> & { eligibility: { conditionId: string; item: string; verdict: '충족' | '확인 필요' | '미충족'; cardIds: string[]; note: string }[] };

export async function runStage2(bidId: string): Promise<FitSummary> {
  const data = getBidData(bidId);
  const rfp = data.rfp!;
  const cards = usableCards(data);
  const areas = getAreas();
  const raw = await ai<RawFit>(bidId, {
    task: 'stage2.fit',
    inputs: [F.rfp, 'profile/cards.json', 'profile/areas.json'],
    system: `RFP 분석서와 ㈜제이엠커리어 사업영역 프로필을 대조해 적합도 요약을 만든다.
- 참가자격(C-ELIG-…)마다 충족 여부와 근거 카드 ID를 적는다. 근거 카드가 "확인됨"이 아니면 "충족"이라고 하지 않는다.
- 직접 해당 영역: 이 RFP의 과업을 그 영역의 사업으로 이미 해 온 경우. 인접 활용: 다른 영역의 역량을 옮겨 쓸 수 있는 경우(직접 수행 아님).
- 관계사(별도 법인) 카드는 자사 직접 실적·역량으로 쓰지 않는다. 인접 활용·참고로만.
- 공백: 대응할 근거 카드가 없는 요구사항(요구 ID 포함).
- 평가항목마다(배점 있는 하위 항목) 판정: 고득점 가능 / 집중 보완 / 감점 위험 / 확인 필요.
- 카드 ID는 주어진 목록에 있는 것만 쓴다.`,
    prompt: [
      wrapData('RFP 분석서', rfpForAi(rfp)),
      wrapData('사업영역', areas.map((a) => `- ${a.name}${a.separateEntity ? ' (관계사 — 별도 법인)' : ''}: ${a.details.join(', ')} | 적합 RFP 유형: ${a.rfpTypes.join(', ')} | 카드 ${a.cardIds.join(', ')}`).join('\n')),
      wrapData('프로필 카드 (사용 가능한 것만)', cardsForAi(cards, data)),
    ].join('\n\n'),
    schema: fitSchema,
  });
  const ok = new Set(cards.map((c) => c.id));
  const status = new Map(getCards().map((c) => [c.id, c.status]));
  const fc = (ids: string[]) => uniq(ids.filter((id) => ok.has(id)));
  const reqIds = new Set(rfp.requirements.map((r) => r.id));
  const leaves = leafEvalItems(rfp.evalItems);

  const fit: FitSummary = {
    eligibility: raw.eligibility.map((e) => {
      const cardIds = fc(e.cardIds);
      const cond = rfp.conditions.find((c) => c.id === e.conditionId);
      const unverified = cardIds.filter((id) => status.get(id) !== '확인됨');
      // 근거가 확인되지 않았으면 "충족"이라고 하지 않는다
      const verdict = e.verdict === '충족' && (!cardIds.length || unverified.length) ? '확인 필요' : e.verdict;
      const note = verdict !== e.verdict ? `${e.note} — 근거 카드 ${unverified.join(', ') || '없음'}가 "확인됨"이 아니어서 "확인 필요"로 표시` : e.note;
      return { item: e.item, verdict, cardIds, page: cond?.page ?? null, note };
    }),
    directAreas: raw.directAreas.map((a) => ({ ...a, cardIds: fc(a.cardIds) })),
    adjacentAreas: raw.adjacentAreas.map((a) => ({ ...a, cardIds: fc(a.cardIds) })),
    gaps: raw.gaps.map((g) => ({ ...g, reqIds: g.reqIds.filter((r) => reqIds.has(r)) })),
    risks: raw.risks,
    evalVerdicts: leaves.map((e) => raw.evalVerdicts.find((v) => v.evalId === e.id) ?? { evalId: e.id, verdict: '확인 필요' as const, reason: '판정 결과 없음' }),
  };
  put(bidId, F.fit, fit);

  const checks: CheckItem[] = fit.eligibility
    .filter((e) => e.verdict === '확인 필요')
    .map((e, i) => ({
      id: `CHK-ELIG-${i + 1}`,
      kind: '실적' as const,
      content: `참가자격 "${e.item}" 근거 확인`,
      reason: e.note,
      cardIds: e.cardIds,
      pageIds: [],
      status: '미해결' as const,
    }));
  mergeChecks(bidId, checks, (c) => c.id.startsWith('CHK-ELIG-'));
  return fit;
}

/* ───────── ③ 특장점 ───────── */
const strengthSchema = S.obj({
  strengths: S.arr(
    S.obj({
      evalId: S.str(),
      text: S.str('강점 한 문장'),
      cardIds: S.arr(S.str(), '근거 카드 ID (1개 이상)'),
      reasons: S.obj({ relevance: S.str('평가 기준과의 관련성'), evidence: S.str('근거의 확인 상태'), inimitability: S.str('경쟁사가 따라 하기 어려운 정도'), recency: S.str('근거의 최신성') }),
    }),
  ),
});

export async function runStage3(bidId: string): Promise<Strength[]> {
  const data = getBidData(bidId);
  const rfp = data.rfp!;
  const fit = get<FitSummary | null>(bidId, F.fit, null);
  if (!fit) throw new Error('앞 단계 결과 없음 — 2_fit/fit.json');
  const cards = usableCards(data);
  const leaves = leafEvalItems(rfp.evalItems);
  const raw = await ai<{ strengths: (Omit<Strength, 'id'>)[] }>(bidId, {
    task: 'stage3.strengths',
    inputs: [F.rfp, F.fit, 'profile/cards.json'],
    system: `평가항목마다 제이엠커리어의 강점을 2~3개 고르고 근거 카드 ID를 연결한다.
- 근거 카드가 없는 강점은 쓰지 않는다. 카드 ID는 주어진 목록의 것만.
- 선별 이유 네 가지(관련성, 근거 확인 상태, 모방 어려움, 최신성)를 적는다. "미확인" 카드에 기댄 강점은 근거 상태에 그 사실을 적는다.
- 관계사(별도 법인) 카드는 자사 강점으로 쓰지 않는다.
- 대상 평가항목: ${leaves.map((e) => `${e.id} ${e.name}(${e.points}점)`).join(', ')}`,
    prompt: [
      wrapData('RFP 분석서', rfpForAi(rfp, { requirements: false })),
      wrapData('적합도 요약', JSON.stringify(fit)),
      wrapData('프로필 카드 (사용 가능한 것만)', cardsForAi(cards, data)),
    ].join('\n\n'),
    schema: strengthSchema,
  });
  const ok = new Map(cards.map((c) => [c.id, c]));
  const out: Strength[] = [];
  for (const e of leaves) {
    const list = raw.strengths
      .filter((s) => s.evalId === e.id)
      .map((s) => ({ ...s, cardIds: uniq(s.cardIds.filter((id) => ok.has(id) && ok.get(id)!.entity === config.company)) }))
      .filter((s) => s.cardIds.length)
      .slice(0, 3);
    for (const s of list) out.push({ id: `S-${String(out.length + 1).padStart(2, '0')}`, ...s });
  }
  put(bidId, F.strengths, out);
  return out;
}
