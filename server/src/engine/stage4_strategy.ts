/**
 * ④ 차별화 전략 (BE-06)
 * - 후보 2~3개: 핵심 메시지, 대응 고배점 항목, 필요한 근거와 확보 상태, 예상 반론, 실행조건, 실패 시나리오, 검증 질문 3개의 답.
 * - 확보 상태는 AI가 아니라 카드의 실제 상태로 정한다(확인됨 = 확보).
 * - 인접 영역에서 옮겨 온 강점은 "직접 수행"으로 쓰지 않는다(스크립트가 한 번 더 고친다).
 * - 전략마다 핵심 메시지 2~3개("문제 → 해법 → 증거")를 만든다. 쓰이는 것은 G3 선택안, 없으면 추천안의 것.
 */
import type { HumanInput, Strategy, WinTheme } from '../../../web/src/types';
import { F, get, getBidData, put } from '../store/bids';
import { getCards } from '../store/profile';
import { ai, cardsForAi, S, usableCards, wrapData } from './common';
import { rfpForAi } from './stage23_fit';
import { uniq } from '../util';

const schema = S.obj({
  strategies: S.arr(
    S.obj({
      name: S.str('전략 이름(짧게)'),
      message: S.str('핵심 메시지 한 문장'),
      targetEvalIds: S.arr(S.str(), '이 전략이 겨냥하는 고배점 평가항목 ID'),
      neededEvidence: S.arr(S.obj({ text: S.str(), cardId: S.nul(S.str()) }), '이 전략을 주장하는 데 필요한 근거'),
      objections: S.arr(S.str(), '평가위원·경쟁사가 낼 예상 반론'),
      conditions: S.obj({ people: S.str('필요 인력'), budget: S.str('필요 예산'), partners: S.str('필요 협력') }),
      failure: S.str('실패 시나리오'),
      verification: S.obj({
        q1: S.str('경쟁사도 똑같이 말할 수 있는가? 에 대한 답'),
        q2: S.str('발주기관이 명시한 문제를 직접 푸는가? 에 대한 답'),
        q3: S.str('우리 근거로 증명할 수 있는가? 에 대한 답'),
      }),
      adjacentNotes: S.arr(S.str(), '인접 영역에서 옮겨 온 부분(직접 수행 아님). 없으면 빈 배열'),
      themes: S.arr(S.obj({ problem: S.str(), solution: S.str(), evidenceCardIds: S.arr(S.str()) }), '이 전략을 택했을 때의 핵심 메시지 2~3개(문제 → 해법 → 증거)'),
      reflectedInputs: S.str('사람의 입력(현장 경험·발주기관 판단)을 이 후보의 어디에 어떻게 반영했는가. 입력이 없으면 "없음"'),
    }),
  ),
  recommendedIndex: S.int('추천안의 배열 위치(0부터)'),
  recommendReason: S.str(),
});
type Raw = {
  strategies: (Omit<Strategy, 'id' | 'recommended' | 'recommendReason' | 'neededEvidence'> & { neededEvidence: { text: string; cardId: string | null }[]; themes: Omit<WinTheme, 'id'>[]; reflectedInputs: string })[];
  recommendedIndex: number;
  recommendReason: string;
};

const DIRECT = /직접\s*(수행|운영)(?!\s*(아님|하지|이\s*아닌|이\s*아님))/g;
export const STRATEGY_IDS = ['ST-A', 'ST-B', 'ST-C'];

export function humanInputsText(inputs: HumanInput[]) {
  return inputs.length ? inputs.map((h) => `- ${h.field} (${h.author}): ${h.content}`).join('\n') : '(없음)';
}

export async function runStage4(bidId: string): Promise<Strategy[]> {
  const data = getBidData(bidId);
  const rfp = data.rfp!;
  if (!data.strengths) throw new Error('앞 단계 결과 없음 — 2_fit/strengths.json');
  const cards = usableCards(data);
  const call = (noCache = false) =>
    ai<Raw>(bidId, {
      task: 'stage4.strategy',
      noCache,
      inputs: [F.rfp, F.fit, F.strengths, 'source/inputs.json', 'profile/cards.json'],
      system: `차별화 전략 후보를 2~3개 만들고 하나를 추천한다.
- 후보마다 핵심 메시지, 대응 고배점 항목(평가항목 ID), 필요한 근거(카드 ID), 예상 반론, 실행조건, 실패 시나리오를 빠짐없이 채운다.
- 차별화 검증 질문 3가지에 답한다: (1) 경쟁사도 똑같이 말할 수 있는가 (2) 발주기관이 명시한 문제를 직접 푸는가 (3) 우리 근거로 증명할 수 있는가.
- 사람의 입력(현장 경험·발주기관 판단)은 사실 정보로 존중하고, 관련 후보의 메시지·실행조건·검증 답에 구체적으로 반영한다(입력의 핵심 표현을 살린다).
- 인접 영역이나 관계사의 역량을 옮겨 올 때 "직접 수행", "직접 운영"처럼 쓰지 않는다. adjacentNotes에 따로 적는다.
- "미확인" 카드에 기대는 근거는 필요한 근거에 그대로 적되, 확보되었다고 말하지 않는다.
- 핵심 메시지의 증거에는 근거 카드 ID를 1개 이상 넣는다.`,
      prompt: [
        wrapData('RFP 분석서', rfpForAi(rfp, { requirements: false })),
        wrapData('적합도 요약', JSON.stringify(data.fit)),
        wrapData('강점 매핑', data.strengths!.map((s) => `- ${s.evalId}: ${s.text} [${s.cardIds.join(', ')}]`).join('\n')),
        wrapData('사람의 입력', humanInputsText(data.humanInputs)),
        wrapData('프로필 카드 (사용 가능한 것만)', cardsForAi(cards, data)),
      ].join('\n\n'),
      schema,
    });
  let raw = await call();
  const empty = (s: Raw['strategies'][number]) => !s.message || !s.targetEvalIds.length || !s.neededEvidence.length || !s.objections.length || !s.failure || !s.conditions.people;
  if (raw.strategies.length < 2 || raw.strategies.some(empty)) raw = await call(true);
  if (raw.strategies.length < 2) throw new Error('전략 후보가 2개 미만입니다');

  const evalIds = new Set(rfp.evalItems.map((e) => e.id));
  const ok = new Set(cards.map((c) => c.id));
  const status = new Map(getCards().map((c) => [c.id, c.status]));
  const fix = (t: string) => t.replace(DIRECT, '인접 영역 경험 활용');
  const rec = Math.min(Math.max(0, raw.recommendedIndex), raw.strategies.length - 1);
  const list = raw.strategies.slice(0, 3);
  const strategies: Strategy[] = list.map((s, i) => {
    const adjacent = s.adjacentNotes.length > 0;
    const t = (x: string) => (adjacent ? fix(x) : x);
    return {
      id: STRATEGY_IDS[i],
      name: t(s.name),
      message: t(s.message),
      targetEvalIds: s.targetEvalIds.filter((id) => evalIds.has(id)),
      // 확보 상태 = 카드의 실제 상태
      neededEvidence: s.neededEvidence.map((n) => {
        const cardId = n.cardId && status.has(n.cardId) ? n.cardId : null;
        return { text: t(n.text), cardId, secured: !!cardId && status.get(cardId) === '확인됨' };
      }),
      objections: s.objections.map(t),
      conditions: { people: t(s.conditions.people), budget: t(s.conditions.budget), partners: t(s.conditions.partners) },
      failure: t(s.failure),
      verification: { q1: t(s.verification.q1), q2: t(s.verification.q2), q3: t(s.verification.q3) },
      recommended: i === rec,
      recommendReason: i === rec ? raw.recommendReason : undefined,
      adjacentNotes: s.adjacentNotes.map((n) => (new RegExp(DIRECT.source).test(n) ? `${fix(n)} (직접 수행 아님)` : n)),
    };
  });
  const themes: Record<string, WinTheme[]> = {};
  list.forEach((s, i) => {
    themes[STRATEGY_IDS[i]] = s.themes.slice(0, 3).map((th, j) => ({
      id: `WT-${STRATEGY_IDS[i].slice(3)}${j + 1}`,
      problem: th.problem,
      solution: s.adjacentNotes.length ? fix(th.solution) : th.solution,
      evidenceCardIds: uniq(th.evidenceCardIds.filter((id) => ok.has(id))),
    }));
  });
  put(bidId, F.strategies, strategies);
  put(bidId, F.themes, themes);
  put(bidId, '3_strategy/reflected_inputs.json', list.map((s, i) => ({ strategyId: STRATEGY_IDS[i], reflectedInputs: s.reflectedInputs })));
  // 전략을 다시 만들면 이전 G3 선택은 새 후보와 맞지 않는다 → 추천안 기준으로 되돌린다(결정 기록은 남아 있다)
  const prev = get<{ selectedStrategyId: string | null }>(bidId, F.selection, { selectedStrategyId: null });
  put(bidId, F.selection, { selectedStrategyId: null, draftBasisStrategyId: STRATEGY_IDS[rec], previousSelection: prev.selectedStrategyId ?? null });
  return strategies;
}
