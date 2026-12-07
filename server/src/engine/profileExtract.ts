/**
 * 문서에서 프로필 카드 후보 추출 (BE-04)
 * - 추출된 카드는 전부 "미확인"이다. 사람이 원본과 대조한 뒤에만 "확인됨"이 된다.
 * - 수치와 출처 쪽수는 스크립트가 원문과 대조한다. 원문에 없는 수치는 넣지 않는다.
 * - 관계사(위너스제이엠, 제이엠코아, 미래솔)는 별도 법인으로 적고 용도를 "참고"로 둔다.
 * - 같은 카드가 이미 있으면 새로 만들지 않는다(이미 "확인됨"인 카드를 덮어쓰지 않는다).
 */
import path from 'node:path';
import type { CardType, ProfileCard } from '../../../web/src/types';
import { callAi } from '../ai/claude';
import { config } from '../config';
import type { Extraction } from '../extract/extract';
import { pagesAsText } from '../extract/extract';
import { profileRoot } from '../store/fsStore';
import { CARD_FIELDS, createCard, getCards } from '../store/profile';
import { knownNames, protectForAi } from '../security/protect';
import { norm } from '../util';
import { S } from './common';
import { verifyPage } from './stage1_rfp';

const TYPES = Object.keys(CARD_FIELDS) as CardType[];

const schema = S.obj({
  cards: S.arr(
    S.obj({
      type: S.enum(TYPES),
      title: S.str('카드 제목(짧게)'),
      fields: S.arr(S.obj({ key: S.str(), value: S.str() }), '종류별 항목. 원문에 있는 값만'),
      entity: S.str('수행 법인. 제이엠커리어가 아니면 그 법인명(관계사 포함)'),
      baseDate: S.nul(S.str('기준일 YYYY-MM (문서 작성 시점)')),
      page: S.nul(S.int('원문 쪽수')),
      quote: S.str('근거가 된 원문 문장(그대로)'),
    }),
  ),
});
type Raw = { cards: { type: CardType; title: string; fields: { key: string; value: string }[]; entity: string; baseDate: string | null; page: number | null; quote: string }[] };

const SYSTEM = `제안서 등 회사 문서에서 ㈜제이엠커리어의 사업영역 프로필 카드 후보를 뽑는다.
카드 종류와 항목(PLAN 3.2):
${TYPES.map((t) => `- ${t}: ${CARD_FIELDS[t].join(', ')}`).join('\n')}
- 원문에 적힌 값만 옮긴다. 수치는 원문 표기 그대로. 원문에 없는 항목은 비운다.
- 수행 법인을 정확히 적는다. 관계사(${config.affiliates.join(', ')})의 실적·서비스는 제이엠커리어의 것이 아니다 — 그 법인명을 entity에 쓴다.
- 카드마다 근거 원문 문장(quote)과 쪽수(page)를 붙인다.
- 성명이 나오면 그대로 두지 말고 첫 글자만 남기고 *로 가린다.`;

const numbersIn = (s: string) => s.match(/\d[\d,.]*/g)?.map((n) => n.replace(/[,.]$/, '')) ?? [];

export interface ExtractReport {
  file: string;
  created: string[];
  skipped: { title: string; reason: string }[];
  cards: ProfileCard[];
}

export async function extractCardCandidates(ex: Extraction, by: string): Promise<ExtractReport> {
  const names = knownNames(getCards());
  const raw = await callAi<Raw>({
    task: 'profile.extract-candidates',
    system: SYSTEM,
    prompt: `<document name="${ex.fileName}" total_pages="${ex.totalPages}">\n${protectForAi(pagesAsText(ex), names)}\n</document>`,
    schema,
    inputs: [ex.fileName],
    logFile: path.join(profileRoot(), 'ai.jsonl'),
  });
  const report: ExtractReport = { file: ex.fileName, created: [], skipped: [], cards: [] };
  const existing = getCards();
  const pageText = (pg: number) => {
    const p = ex.pages.find((x) => x.page === pg);
    return p ? (p.text + '\n' + p.tables.flat(2).join(' ')).replace(/\s/g, '') : '';
  };
  for (const c of raw.cards) {
    // 쪽수 확정: 인용으로 찾는다
    const v = verifyPage(ex, c.page, c.quote);
    if (!v.verified || v.page === null) {
      report.skipped.push({ title: c.title, reason: '근거 문장을 원문에서 찾지 못함' });
      continue;
    }
    // 수치 대조: 그 쪽 원문에 없는 수치는 넣지 않는다
    const text = pageText(v.page);
    const fields: Record<string, string> = {};
    const dropped: string[] = [];
    for (const f of c.fields) {
      const bad = numbersIn(f.value).filter((n) => !text.includes(n) && !text.includes(n.replace(/,/g, '')));
      if (bad.length) dropped.push(`${f.key}(${bad.join(',')})`);
      else fields[f.key] = f.value;
    }
    // 수행 법인: 관계사 이름이 보이면 그 법인으로
    const blob = `${c.title} ${Object.values(fields).join(' ')} ${c.quote}`;
    const aff = config.affiliates.find((a) => blob.includes(a));
    const entity = aff ?? (c.entity?.trim() || config.company);
    // 중복: 같은 종류·제목의 카드가 이미 있으면 만들지 않는다
    const dup = existing.find((e) => e.type === c.type && (norm(e.title) === norm(c.title) || (e.source?.includes(ex.fileName) && norm(e.title).includes(norm(c.title).slice(0, 8)))));
    if (dup) {
      report.skipped.push({ title: c.title, reason: `이미 있는 카드 ${dup.id}(${dup.status}) — 덮어쓰지 않음` });
      continue;
    }
    try {
      const card = createCard(
        {
          type: c.type,
          title: c.title,
          fields,
          entity,
          usage: entity !== config.company ? '참고' : c.type === '실적' || c.type === '인프라·인증' ? '적격·계량' : '일반 경험',
          baseDate: c.baseDate && /^\d{4}-\d{2}$/.test(c.baseDate) ? c.baseDate : new Date().toISOString().slice(0, 7),
          source: `${ex.fileName} p.${v.page}${dropped.length ? ` (원문과 다른 수치 제외: ${dropped.join(', ')})` : ''}`,
        },
        by,
      );
      existing.push(card);
      report.created.push(card.id);
      report.cards.push(card);
    } catch (e) {
      report.skipped.push({ title: c.title, reason: (e as Error).message });
    }
  }
  return report;
}
