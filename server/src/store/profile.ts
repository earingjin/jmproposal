/**
 * 사업영역 프로필 (BE-04) — 입찰 폴더와 분리된 data/profile/
 *   cards.json       프로필 카드 (종류별 항목, 용도, 상태, 기준일, 수행 법인, 증빙, 상태 변경 이력)
 *   areas.json       사업영역 (영역명, 세부 사업, 적합한 RFP 유형, 연결 카드 ID)
 *   approvals.jsonl  G2 승인 이력 (BE-12: 다음 입찰에서 다시 묻지 않기 위한 기록, 추가만 한다)
 */
import path from 'node:path';
import type { BusinessArea, CardStatus, CardType, CardUsage, Profile, ProfileCard } from '../../../web/src/types';
import { config } from '../config';
import { appendJsonl, exists, profileRoot, readJson, readJsonl, writeJson } from './fsStore';
import { HttpError, nowIso, sha256 } from '../util';

const cardsFile = () => path.join(profileRoot(), 'cards.json');
const areasFile = () => path.join(profileRoot(), 'areas.json');
const approvalsFile = () => path.join(profileRoot(), 'approvals.jsonl');

export const CARD_PREFIX: Record<CardType, string> = {
  사업영역: 'C-A',
  실적: 'C-R',
  인력: 'C-H',
  '프로그램·솔루션': 'C-P',
  '인프라·인증': 'C-I',
  '협력 네트워크': 'C-N',
  '경험 지식': 'C-K',
};
/** 종류별 항목 (PLAN 3.2) */
export const CARD_FIELDS: Record<CardType, string[]> = {
  사업영역: ['영역명', '대상 고객', '제공 서비스', '대표 실적 ID', '관련 인력·프로그램 ID'],
  실적: ['사업명', '발주기관', '기간', '금액', '역할', '성과 수치와 산식', '증빙 종류·위치'],
  인력: ['성명', '전문 분야', '자격', '경력', '소속·계약 관계', '투입 가능 여부', '기준일'],
  '프로그램·솔루션': ['내용', '대상', '운영 실적', '상태'],
  '인프라·인증': ['지사·센터', '인증·수상(유효기간)', '시스템'],
  '협력 네트워크': ['기관·기업', '협력 범위', '문서 근거', '공개 동의 여부'],
  '경험 지식': ['수주·실주 사례', '심사 의견', '판단 기준'],
};
const TYPES = Object.keys(CARD_PREFIX) as CardType[];
const USAGES: CardUsage[] = ['적격·계량', '일반 경험', '참고'];
const STATUSES: CardStatus[] = ['확인됨', '미확인', '사용 금지'];

export async function initProfile() {
  if (exists(cardsFile())) return;
  if (config.seedProfile) {
    // 2026 운영제안서에서 옮긴 카드 (현재 값·증빙은 프로필 담당자가 대조해야 한다)
    const { seedProfile } = await import('../../../web/src/data/seed/profile');
    const p = seedProfile();
    writeJson(cardsFile(), p.cards);
    writeJson(areasFile(), p.areas);
  } else {
    writeJson(cardsFile(), []);
    writeJson(areasFile(), []);
  }
}

export const getCards = (): ProfileCard[] => readJson<ProfileCard[]>(cardsFile(), []);
export const getAreas = (): BusinessArea[] => readJson<BusinessArea[]>(areasFile(), []);
export const getProfile = (): Profile => ({ areas: getAreas(), cards: getCards() });
const saveCards = (cards: ProfileCard[]) => writeJson(cardsFile(), cards);

export const isAffiliateEntity = (entity: string) => entity.trim() !== config.company;

function nextId(cards: ProfileCard[], type: CardType) {
  const prefix = CARD_PREFIX[type];
  const max = cards.filter((c) => c.id.startsWith(prefix)).reduce((m, c) => Math.max(m, Number(c.id.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

export type NewCard = Omit<ProfileCard, 'id' | 'history' | 'usage' | 'status'> & { usage?: CardUsage; status?: CardStatus };

/** 저장 규칙 검사. 위반이면 거부한다 */
function validate(card: Partial<ProfileCard> & { type: CardType }) {
  if (!TYPES.includes(card.type)) throw new HttpError(400, `알 수 없는 카드 종류: ${card.type}`);
  if (!card.title?.trim()) throw new HttpError(400, '카드 제목이 없습니다');
  if (card.type === '실적' && !card.entity?.trim()) throw new HttpError(400, '실적 카드는 수행 법인이 있어야 저장됩니다 (관계사 실적이 자사 실적으로 섞이지 않게)');
  if (!card.entity?.trim()) throw new HttpError(400, '수행 법인이 없습니다');
  if (card.usage && !USAGES.includes(card.usage)) throw new HttpError(400, `알 수 없는 용도: ${card.usage}`);
  if (card.status && !STATUSES.includes(card.status)) throw new HttpError(400, `알 수 없는 상태: ${card.status}`);
  if (card.baseDate && !/^\d{4}-\d{2}$/.test(card.baseDate)) throw new HttpError(400, '기준일은 YYYY-MM 형식입니다');
}

export function createCard(input: NewCard, by: string): ProfileCard {
  validate(input as ProfileCard);
  const cards = getCards();
  const affiliate = isAffiliateEntity(input.entity);
  const card: ProfileCard = {
    ...input,
    id: nextId(cards, input.type),
    fields: Object.fromEntries(CARD_FIELDS[input.type].map((k) => [k, input.fields?.[k] ?? ''])),
    // 관계사 카드의 기본 용도는 "참고" (CLAUDE.md, BE-04)
    usage: affiliate ? '참고' : (input.usage ?? '일반 경험'),
    // 새로 저장되는 카드는 사람이 원본과 대조하기 전까지 "미확인"
    status: input.status === '사용 금지' ? '사용 금지' : '미확인',
    history: [{ at: nowIso(), by, from: '미확인', to: input.status === '사용 금지' ? '사용 금지' : '미확인', note: input.source ? `생성 — ${input.source}` : '생성' }],
  };
  if (input.fields) for (const [k, v] of Object.entries(input.fields)) if (!(k in card.fields)) card.fields[k] = v;
  saveCards([...cards, card]);
  return card;
}

export function updateCard(id: string, patch: Partial<ProfileCard>, by: string): ProfileCard {
  const cards = getCards();
  const i = cards.findIndex((c) => c.id === id);
  if (i < 0) throw new HttpError(404, `카드 없음: ${id}`);
  const { status: _s, history: _h, id: _id, ...rest } = patch;
  const next = { ...cards[i], ...rest, fields: { ...cards[i].fields, ...(rest.fields ?? {}) } };
  validate(next);
  // 중요 값이 바뀌면 이력에 남긴다 (상태는 바뀌지 않음 — 상태 변경은 changeStatus로)
  if (fingerprint(next) !== fingerprint(cards[i])) next.history = [...next.history, { at: nowIso(), by, from: next.status, to: next.status, note: '중요 값 수정' }];
  cards[i] = next;
  saveCards(cards);
  return next;
}

export function changeStatus(id: string, to: CardStatus, by: string, evidence?: { kind: string; location: string }, note?: string): ProfileCard {
  if (!STATUSES.includes(to)) throw new HttpError(400, `알 수 없는 상태: ${to}`);
  if (!by?.trim()) throw new HttpError(400, '누가 바꾸는지 적어야 합니다');
  if (to === '확인됨' && (!evidence?.kind?.trim() || !evidence?.location?.trim())) throw new HttpError(400, '"확인됨"으로 바꾸려면 증빙 종류와 위치가 있어야 합니다');
  if (to !== '확인됨' && !note?.trim()) throw new HttpError(400, '상태를 바꾸는 이유를 적어야 합니다');
  const cards = getCards();
  const i = cards.findIndex((c) => c.id === id);
  if (i < 0) throw new HttpError(404, `카드 없음: ${id}`);
  const c = cards[i];
  const at = nowIso();
  cards[i] = {
    ...c,
    status: to,
    evidence: to === '확인됨' && evidence ? { by, kind: evidence.kind, location: evidence.location, at } : c.evidence,
    history: [...c.history, { at, by, from: c.status, to, evidence: evidence ? `${evidence.kind} — ${evidence.location}` : undefined, note }],
  };
  saveCards(cards);
  return cards[i];
}

/* ───────── G2 승인 이력 (BE-12) ───────── */

/** 카드의 중요 값(수치, 기간, 상태, 기준일, 수행 법인)의 지문. 바뀌면 다시 묻는다 */
export function fingerprint(c: ProfileCard): string {
  const nums = Object.entries(c.fields)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${(v.match(/[\d][\d.,~\-]*/g) ?? []).join('/')}`)
    .join(';');
  return sha256([c.status, c.baseDate, c.entity, nums, c.fields['기간'] ?? '', c.fields['인증·수상(유효기간)'] ?? ''].join('|')).slice(0, 16);
}

interface Approval {
  cardId: string;
  fingerprint: string;
  bidId: string;
  decision: '채택' | '제외' | '보류';
  by: string;
  at: string;
}

export function recordApproval(a: Omit<Approval, 'fingerprint' | 'at'>) {
  const card = getCards().find((c) => c.id === a.cardId);
  if (!card) return;
  appendJsonl(approvalsFile(), { ...a, fingerprint: fingerprint(card), at: nowIso() });
}

/** 다른 입찰에서의 G2 승인 → "이전 승인 있음" / 그 뒤 중요 값이 바뀌었으면 "다시 확인 필요" */
export function priorApprovals(bidId: string): Record<string, '이전 승인 있음' | '다시 확인 필요'> {
  const cards = new Map(getCards().map((c) => [c.id, c]));
  const out: Record<string, '이전 승인 있음' | '다시 확인 필요'> = {};
  const latest = new Map<string, Approval>();
  for (const a of readJsonl<Approval>(approvalsFile())) if (a.bidId !== bidId) latest.set(a.cardId, a);
  for (const [cardId, a] of latest) {
    if (a.decision !== '채택') continue;
    const c = cards.get(cardId);
    if (!c) continue;
    out[cardId] = fingerprint(c) === a.fingerprint ? '이전 승인 있음' : '다시 확인 필요';
  }
  return out;
}
