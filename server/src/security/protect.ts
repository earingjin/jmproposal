/**
 * 데이터 보호 (BE-13)
 * - 인력 성명 마스킹: 저장(입찰 폴더)·출력·AI 전송 시 "김**" 형태로 바꾼다 (RFP p.12 표기 규칙과 같은 모양).
 * - 개인정보로 보이는 내용(주민번호, 전화번호, 이메일) 탐지: 등록 시 경고하고 AI로 보낼 때 가린다.
 */
import type { ProfileCard } from '../../../web/src/types';
import { escapeRe } from '../util';

export const maskName = (name: string) => (name ? name.slice(0, 1) + '*'.repeat(Math.max(2, name.length - 1)) : '');

/** 프로필의 인력 카드에 적힌 실명 목록 */
export function knownNames(cards: ProfileCard[]): string[] {
  return [...new Set(cards.filter((c) => c.type === '인력').map((c) => (c.fields['성명'] ?? '').trim()).filter((n) => n.length >= 2 && !n.includes('*')))];
}

/** "성명: 홍길동", "PM 홍길동" 같은 표기에서 이름을 찾는다 (프로필에 없는 이름 대비) */
const LABELLED_NAME = /(성\s*명|이\s*름|담당자|센터장|PM|책임자|컨설턴트)\s*[:：]?\s*([가-힣]{2,4})(?=\s|$|[,()·/])/g;
const NOT_NAMES = new Set(['운영', '관리', '전담', '후보', '배치', '선정', '경력', '자격', '투입', '역할', '포함', '대상', '필수', '우대', '직접', '총괄', '이상', '이하', '등급', '구성', '확보', '확인', '외부', '내부', '상근', '비상주', '전문', '현직', '지원', '채용', '교육', '양성', '풀', '모집', '육성']);

const SURNAMES = new Set('김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용예봉경사부'.split(''));

export function detectNames(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(LABELLED_NAME)) {
    const label = m[1].replace(/\s/g, '');
    const n = m[2];
    if (NOT_NAMES.has(n) || NOT_NAMES.has(n.slice(0, 2)) || !SURNAMES.has(n[0])) continue;
    // "성명/이름" 표기는 2~4자, 직책 뒤의 이름은 흔한 3자 이름만 (직책 뒤 일반 낱말을 가리지 않게)
    if (label === '성명' || label === '이름' || n.length === 3) out.add(n);
  }
  return [...out];
}

export function maskNames(text: string, names: string[]): string {
  let t = text;
  for (const n of [...names].sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(escapeRe(n), 'g'), maskName(n));
  return t;
}

const PII = [
  { label: '주민등록번호 형식', re: /(?<!\d)\d{6}\s*-\s*[1-4]\d{6}(?!\d)/g, mask: '[주민번호 가림]' },
  { label: '휴대전화 번호 형식', re: /(?<!\d)01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)/g, mask: '[전화번호 가림]' },
  { label: '이메일 주소', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, mask: '[이메일 가림]' },
];

/** 등록 시 경고 (BE-13): 건수만 알리고 값은 보여 주지 않는다 */
export function piiWarnings(text: string): string[] {
  const w: string[] = [];
  for (const p of PII) {
    const n = text.match(p.re)?.length ?? 0;
    if (n) w.push(`${p.label}으로 보이는 내용 ${n}건 (AI로 보낼 때 가립니다)`);
  }
  return w;
}

export function redactPii(text: string): string {
  let t = text;
  for (const p of PII) t = t.replace(p.re, p.mask);
  return t;
}

/** AI로 보내기 전 정리: 개인정보 가림 + 실명 마스킹 */
export function protectForAi(text: string, names: string[]): string {
  return maskNames(redactPii(text), [...names, ...detectNames(text)]);
}

/** 가격 원본으로 보이는 파일 (AI로 보내지 않는다) */
export const isPriceFile = (fileName: string) => /가격|산출\s*내역|견적|투찰|원가\s*계산|price|quotation/i.test(fileName);
