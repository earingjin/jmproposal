/**
 * 문구 규칙 (AI 없음). 작성 단계의 근거 통제(BE-07)와 규칙 검사(BE-08)가 같이 쓴다.
 */
import type { Condition, PageVisual, ProfileCard } from '../../../web/src/types';
import { escapeRe } from '../util';

/** 제출 본문에 섞이면 안 되는 내부 문구 (P3) */
export const INTERNAL_PHRASES = ['확인 필요', '작성 지시', '검토 의견', 'TODO', 'FIXME', '미확인', '[[', '내부 메모', '(확인요)', 'TBD'];
export const hasInternal = (t: string) => INTERNAL_PHRASES.find((w) => t.includes(w)) ?? null;

/**
 * RFP의 금지 표현("∼할 수도 있다" 등)을 본문 검색용 정규식으로 바꾼다.
 * 앞의 ∼와 조사, 끝의 "다"를 떼고 띄어쓰기 차이를 허용한다: "∼이 가능하다" → /가능하/
 */
export function bannedRegexes(cond: Condition | undefined): { label: string; re: RegExp }[] {
  const ks = cond?.value ? (cond.match?.keywords ?? []) : [];
  return ks
    .map((k) => {
      let s = k.replace(/^[\s∼~〜…\.]+/, '').replace(/[\s.。"”']+$/, '');
      s = s.replace(/^(이|가|을|를|은|는)\s+/, '');
      s = s.replace(/(다|합니다|습니다)$/, '');
      const parts = s.split(/\s+/).filter(Boolean).map(escapeRe);
      if (!parts.length) return null;
      return { label: k.trim(), re: new RegExp(parts.join('\\s*')) };
    })
    .filter((x): x is { label: string; re: RegExp } => !!x);
}

/** 시각 자료(표·도식)의 글자 — 규칙 검사·검수가 본문과 함께 본다 */
export const visualText = (v: PageVisual | null | undefined) =>
  v ? [v.title, ...v.items.map((i) => `${i.label} ${i.detail}`), ...(v.table ? [v.table.head.join(' '), ...v.table.rows.map((r) => r.join(' '))] : [])].join('\n') : '';

/** 문장 단위로 나눈다 */
export const sentences = (t: string) => t.split(/(?<=[.!?。])\s+|(?<=다\.)\s*|(?<=니다\.)\s*/).filter((s) => s.trim());

/** 미확인 카드의 주장을 확정 표현으로 쓴 문장인지: 카드의 수치를 쓰거나 보유·수행을 단정한다 */
const ASSERT = /(보유하고\s*있|보유한|운영하고\s*있|운영해\s*왔|수행했|수행해\s*왔|수행한\s*실적|달성했|달성한|확보하고\s*있|확보한|검증된|입증된|인증을\s*받|선정되었)/;
export function claimNumbers(card: ProfileCard): string[] {
  const blob = `${card.title} ${Object.values(card.fields).join(' ')}`;
  return [...new Set((blob.match(/\d[\d,.]*\s*(명|개|건|년|억|만|천|%|회|시간|원|곳|개소|개사)/g) ?? []).map((s) => s.replace(/\s/g, '')))];
}
/** ignore: RFP에도 있는 수치(요구 조건 등)는 카드의 주장으로 보지 않는다 */
export function assertsUnverified(text: string, cards: ProfileCard[], ignore = ''): string | null {
  const flat = text.replace(/\s/g, '');
  for (const c of cards) {
    const n = claimNumbers(c).find((x) => flat.includes(x) && !ignore.includes(x));
    if (n) return `${c.id}의 수치 "${n}"를 확정 표현으로 사용`;
  }
  if (cards.length && ASSERT.test(text)) return `미확인 근거(${cards.map((c) => c.id).join(', ')})에 기대 단정 표현 사용`;
  return null;
}

/* ───────── 수치 읽기 (규칙 검사) ───────── */
const MONEY: Record<string, number> = { 원: 1, 천원: 1_000, 만원: 10_000, 백만원: 1_000_000, 천만원: 10_000_000, 억원: 100_000_000, 억: 100_000_000 };
export const isMoneyUnit = (u: string) => u in MONEY;
/** 값과 단위를 같은 기준(원·명·시간 …)으로 바꾼다 */
export function toBase(value: number, unit: string): { v: number; family: string } {
  const u = unit.replace(/\s/g, '');
  if (u in MONEY) return { v: value * MONEY[u], family: 'money' };
  return { v: value, family: u };
}
/**
 * 문장에서 키워드 근처의 수치를 찾는다. 예: keywords=["상근"], unit="명" → "상근 인력 4명" → 4
 * 금액 단위는 천원·만원·억원 등을 모두 읽는다.
 */
export function findQuantities(text: string, keywords: string[], unit: string): { value: number; raw: string; sentence: string }[] {
  const money = isMoneyUnit(unit.replace(/\s/g, ''));
  const unitRe = money ? '(억\\s*원|억|천만\\s*원|백만\\s*원|만\\s*원|천\\s*원|원)' : `(${escapeRe(unit)})`;
  const re = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${unitRe}`, 'g');
  const out: { value: number; raw: string; sentence: string }[] = [];
  for (const s of text.split(/\n|(?<=[.!?])\s+/)) {
    if (!keywords.every((k) => s.includes(k))) continue;
    for (const m of s.matchAll(re)) {
      const n = Number(m[1].replace(/,/g, ''));
      if (isNaN(n)) continue;
      out.push({ value: toBase(n, m[2].replace(/\s/g, '')).v, raw: m[0], sentence: s.trim() });
    }
  }
  return out;
}
