/**
 * 처리 단계 공통: JSON 스키마 도우미, AI 입력 구성, 근거 카드 요약
 */
import type { BidData, CardStatus, ProfileCard } from '../../../web/src/types';
import { bidPath } from '../store/fsStore';
import { F, get, getSources } from '../store/bids';
import { getCards } from '../store/profile';
import type { Extraction } from '../extract/extract';
import { pagesAsText } from '../extract/extract';
import { knownNames, protectForAi } from '../security/protect';
import { config } from '../config';
import { callAi } from '../ai/claude';
import type { AiCall } from '../ai/claude';

/* ───────── JSON 스키마 ───────── */
export const S = {
  str: (description?: string) => ({ type: 'string', ...(description ? { description } : {}) }),
  num: (description?: string) => ({ type: 'number', ...(description ? { description } : {}) }),
  int: (description?: string) => ({ type: 'integer', ...(description ? { description } : {}) }),
  bool: () => ({ type: 'boolean' }),
  nul: (t: object) => ({ anyOf: [t, { type: 'null' }] }),
  enum: (values: string[], description?: string) => ({ type: 'string', enum: values, ...(description ? { description } : {}) }),
  arr: (items: object, description?: string) => ({ type: 'array', items, ...(description ? { description } : {}) }),
  obj: (properties: Record<string, object>, optional: string[] = []) => ({
    type: 'object',
    properties,
    required: Object.keys(properties).filter((k) => !optional.includes(k)),
    additionalProperties: false,
  }),
};

/* ───────── 자료 ───────── */
export function getExtraction(bidId: string, sid: string): Extraction | null {
  return get<Extraction | null>(bidId, F.extract(sid), null);
}

/** AI로 보낼 문서 묶음. 가격 원본은 넣지 않는다(BE-13). 실명·개인정보를 가린다 */
export function documentsForAi(bidId: string, filter?: (kind: string, category: string) => boolean, maxCharsPerDoc = 180_000) {
  const names = knownNames(getCards());
  const docs: string[] = [];
  const used: string[] = [];
  const skipped: string[] = [];
  for (const s of getSources(bidId)) {
    if (filter && !filter(s.kind, s.category)) continue;
    if (s.priceOriginal) {
      skipped.push(`${s.fileName} (가격 원본 — AI로 보내지 않음)`);
      continue;
    }
    const ex = getExtraction(bidId, s.id);
    if (!ex || !ex.pages.length) {
      skipped.push(`${s.fileName} (추출 결과 없음)`);
      continue;
    }
    used.push(`source/${s.fileName}`);
    docs.push(`<document id="${s.id}" kind="${s.kind}" category="${s.category}" name="${s.fileName}" total_pages="${ex.totalPages}">\n${protectForAi(pagesAsText(ex, { maxChars: maxCharsPerDoc }), names)}\n</document>`);
  }
  return { text: docs.join('\n\n'), used, skipped };
}

/** 근거 카드를 AI에 줄 요약 (실명 가림, 상태·법인·용도 포함) */
export function cardsForAi(cards: ProfileCard[], data?: Pick<BidData, 'evidenceDecisions'>) {
  const names = knownNames(getCards());
  return cards
    .map((c) => {
      const g2 = data?.evidenceDecisions?.[c.id];
      const fields = Object.entries(c.fields)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' / ');
      return protectForAi(`- ${c.id} [${c.type}] ${c.title} | 상태=${c.status} | 수행법인=${c.entity}${c.entity !== config.company ? '(관계사·별도 법인)' : ''} | 용도=${c.usage} | 기준일=${c.baseDate}${g2 ? ` | G2=${g2}` : ''}\n  ${fields}`, names);
    })
    .join('\n');
}

/** 이 입찰에서 쓸 수 있는 카드: "사용 금지"와 G2 "제외"를 뺀다 (BE-05) */
export function usableCards(data: Pick<BidData, 'evidenceDecisions'>): ProfileCard[] {
  return getCards().filter((c) => c.status !== '사용 금지' && data.evidenceDecisions[c.id] !== '제외');
}

export const cardStatusOf = (id: string, cards: ProfileCard[]): CardStatus | '없음' => cards.find((c) => c.id === id)?.status ?? '없음';

/** 저장된 응답을 쓰지 않고 새로 실행할 입찰 (실행 옵션 noCache) */
export const freshAiBids = new Set<string>();

/** 입찰용 AI 호출 (기록 파일을 자동으로 정한다) */
export function ai<T>(bidId: string, c: Omit<AiCall, 'logFile'>): Promise<T> {
  return callAi<T>({ ...c, noCache: c.noCache || freshAiBids.has(bidId), logFile: bidPath(bidId, F.aiLog) });
}

export const wrapData = (tag: string, body: string) => `<data name="${tag}">\n${body}\n</data>`;
