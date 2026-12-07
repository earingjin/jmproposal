/**
 * ⑦ 출력 (BE-10)
 * 사업제안서(DOCX·PPTX), 평가항목 조견표, 요구사항 대응표, 전략 결정서, 모의 평가서, 확인 필요 목록,
 * 제출 조건 최종 점검표, 발표 원고·예상 Q&A를 6_out/에 만든다. 외부로 보내는 동작은 없다(P6).
 * 미결 판단·미해결 항목이 있으면 "후보본", G3 미선택이면 "추천안 기준 초안"을 표시한다.
 */
import path from 'node:path';
import type { BidData, Deliverable, DeliverableKind, Gate, Presentation } from '../../../web/src/types';
import { GATES } from '../../../web/src/types';
import { bidPath, removeDirContents, writeText } from '../store/fsStore';
import { F, getBid, getBidData, put, runLog } from '../store/bids';
import { getCards } from '../store/profile';
import { ruleChecks } from '../rules/ruleChecks';
import { bannerText, proposalDocx, proposalPptx, simpleDocx, toCsv, tocRows } from '../output/documents';
import type { Flag } from '../output/documents';
import { nowIso } from '../util';
import { ai, S, wrapData } from './common';

/** 미결 판단: 단계가 끝났는데 결정 기록이 없는 G1~G4 */
export function pendingGates(d: BidData, stagesDone: (no: number) => boolean): Gate[] {
  return GATES.filter((g) => g.gate !== 'G5' && stagesDone(g.stage) && !d.decisions.some((x) => x.gate === g.gate)).map((g) => g.gate);
}

export function outputFlags(bidId: string) {
  const bid = getBid(bidId);
  const d = getBidData(bidId);
  const done = (no: number) => bid.stages.find((s) => s.no === no)?.status === '완료' || no === 7;
  const gates = pendingGates(d, done);
  const open = d.checks.filter((c) => c.status === '미해결').length;
  const violations = d.rfp && d.pages ? ruleChecks({ rfp: d.rfp, pages: d.pages, cards: getCards(), commitments: d.commitments, presentation: d.presentation }).filter((r) => r.verdict === '위반').length : 0;
  const flags: Flag[] = [];
  if (gates.length || open || violations) flags.push('후보본');
  if (!d.selectedStrategyId) flags.push('추천안 기준');
  return { flags, gates, open, violations };
}

/* ───────── 발표 원고·예상 Q&A ───────── */
const ptSchema = S.obj({
  sections: S.arr(S.obj({ title: S.str(), minutes: S.int(), script: S.str('발표 원고(말하듯이)'), themeIds: S.arr(S.str()) })),
  qna: S.arr(S.obj({ q: S.str(), a: S.str() })),
});

async function buildPresentation(bidId: string, d: BidData): Promise<{ p: Presentation; limit: number | null }> {
  const limitCond = d.rfp!.conditions.find((c) => c.id === 'C-PT-TIME');
  const limit = limitCond?.value !== null && limitCond?.numeric != null ? limitCond.numeric : null;
  const strategy = d.strategies?.find((s) => s.id === (d.selectedStrategyId ?? d.draftBasisStrategyId));
  const raw = await ai<Presentation>(bidId, {
    task: 'stage7.presentation',
    inputs: [F.strategies, F.themes, '4_draft/pages (본문)', F.rfp],
    system: `제안 발표 원고와 예상 질의응답을 만든다. 발표자는 PM(센터장)이다(성명 쓰지 않음).
- 구간 4~7개, 구간마다 제목·분·원고·관련 핵심 메시지 ID. ${limit ? `구간 시간의 합은 ${limit}분 이하.` : '발표 제한 시간은 RFP에서 찾지 못했다(미추출) — 합계 15분 안팎으로 잡는다.'}
- 원고는 본문과 같은 내용·수치만 쓴다. "확인됨"이 아닌 근거에 기댄 내용은 계획으로 말한다.
- 예상 질문 6~10개와 답. 평가위원이 물을 만한 약점(예산·KPI·인력·위기관리)을 포함한다.`,
    prompt: [
      wrapData('전략', strategy ? `${strategy.name}: ${strategy.message}` : ''),
      wrapData('핵심 메시지', (d.themes ?? []).map((t) => `- ${t.id}: ${t.problem} → ${t.solution}`).join('\n')),
      wrapData('평가항목', d.rfp!.evalItems.map((e) => `- ${e.id} ${e.name} ${e.points}점`).join('\n')),
      wrapData('제안서 본문', (d.pages ?? []).filter((p) => p.kind !== '조견표').map((p) => `[${p.id}] ${p.headline}\n${p.body.map((b) => b.text).join(' ')}`).join('\n')),
    ].join('\n\n'),
    schema: ptSchema,
  });
  const p: Presentation = { sections: raw.sections.map((s) => ({ ...s, minutes: Math.max(1, Math.round(s.minutes)) })), qna: raw.qna };
  // 제한 시간 검산(스크립트): 넘으면 비례로 줄인다
  if (limit) {
    let total = p.sections.reduce((a, s) => a + s.minutes, 0);
    if (total > limit) {
      p.sections = p.sections.map((s) => ({ ...s, minutes: Math.max(1, Math.floor((s.minutes * limit) / total)) }));
      total = p.sections.reduce((a, s) => a + s.minutes, 0);
      for (let i = p.sections.length - 1; total > limit && i >= 0; i--) if (p.sections[i].minutes > 1) (p.sections[i].minutes--, total--);
    }
  }
  return { p, limit };
}

export async function runStage7(bidId: string) {
  let d = getBidData(bidId);
  if (!d.rfp || !d.pages || !d.mockEval) throw new Error('앞 단계 결과 없음 — 1_rfp/, 4_draft/, 5_eval/');
  const { p: presentation, limit } = await buildPresentation(bidId, d);
  removeDirContents(bidPath(bidId, '6_out'));
  put(bidId, F.presentation, presentation);
  d = getBidData(bidId);
  const bid = getBid(bidId);
  const cards = getCards();
  const { flags, gates, open } = outputFlags(bidId);
  const banner = bannerText(flags, open, gates);
  const pages = d.pages!;
  const items = d.rfp!.evalItems;
  const v = bid.draftVersion;
  const out = (name: string) => bidPath(bidId, '6_out', name);
  const files: Record<DeliverableKind, string[]> = {} as Record<DeliverableKind, string[]>;
  const at = nowIso();
  const safe = bid.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);

  const write = (kind: DeliverableKind, name: string, content: string | Buffer) => {
    writeText(out(name), content);
    files[kind] = [...(files[kind] ?? []), name];
  };

  // 사업제안서
  write('사업제안서 (DOCX·PPTX)', `${safe}_제안서_v${v}.docx`, await proposalDocx(bid, d, pages, cards, banner));
  write('사업제안서 (DOCX·PPTX)', `${safe}_제안서_v${v}.pptx`, await proposalPptx(bid, d, pages, cards, banner));

  // 평가항목 조견표
  const toc = tocRows(d, pages);
  write('평가항목 조견표', `평가항목_조견표_v${v}.csv`, toCsv([[`${bid.name} — 평가항목 조견표 (초안 v${v})`], [banner], ['평가항목 ID', '평가항목', '배점', '제안서 쪽', '페이지 ID'], ...toc.map((r) => [r.evalId, r.name, r.points, r.from === r.to ? r.from : `${r.from}-${r.to}`, r.pageIds.join(' ')])], cards));

  // 요구사항 대응표
  const nums = new Map(pages.map((p, i) => [p.id, i + 1]));
  write('요구사항 대응표', `요구사항_대응표_v${v}.csv`, toCsv([[`${bid.name} — 요구사항 대응표 (초안 v${v})`], [banner], ['요구 ID', '구분', '요구사항', '원문 쪽수', '대응 페이지', '제안서 쪽'], ...d.rfp!.requirements.map((r) => { const ps = pages.filter((p) => p.reqIds.includes(r.id)); return [r.id, r.type, r.text, r.page ?? '미추출', ps.map((p) => p.id).join(' ') || '누락', ps.map((p) => nums.get(p.id)).join(' ')]; })], cards));

  // 전략 결정서
  const sel = d.strategies?.find((s) => s.id === (d.selectedStrategyId ?? d.draftBasisStrategyId));
  write(
    '전략 결정서',
    `전략_결정서_v${v}.docx`,
    await simpleDocx(`${bid.name} — 전략 결정서`, banner, [
      { p: `기준 전략: ${sel?.name ?? '없음'} ${d.selectedStrategyId ? '(G3 선택)' : '(추천안 — G3 미선택)'}` },
      { p: `핵심 메시지: ${sel?.message ?? ''}` },
      { h: '전략 후보' },
      { table: { head: ['ID', '이름', '핵심 메시지', '대응 항목', '추천'], rows: (d.strategies ?? []).map((s) => [s.id, s.name, s.message, s.targetEvalIds.map((id) => items.find((e) => e.id === id)?.name ?? id).join(', '), s.recommended ? `추천 — ${s.recommendReason ?? ''}` : '']) } },
      { h: '핵심 메시지 (문제 → 해법 → 증거)' },
      ...(d.themes ?? []).map((t) => ({ p: `${t.id}: ${t.problem} → ${t.solution} → 증거 ${t.evidenceCardIds.join(', ')}` })),
      { h: 'G3 결정 이력' },
      { table: { head: ['시각', '누가', '무엇을', '왜', '판'], rows: d.decisions.filter((x) => x.gate === 'G3').map((x) => [x.at, x.who, x.what, x.why, x.version]) } },
      { p: '※ 이 결정서는 사내 공식 결재를 대체하지 않습니다.' },
    ], cards),
  );

  // 모의 평가서
  const rounds = [...new Set(d.mockEval!.map((r) => r.round))].sort();
  write(
    '모의 평가서',
    `모의_평가서_v${v}.docx`,
    await simpleDocx(`${bid.name} — 모의 평가서`, banner, [
      { p: '수정 우선순위를 정하는 내부 지표 — 실제 점수 예측 아님' },
      ...rounds.flatMap((rd) => [
        { h: `${rd}회차` },
        { table: { head: ['관점', '평가항목', '배점', '등급', '이유'], rows: d.mockEval!.filter((r) => r.round === rd).map((r) => [r.perspective, items.find((e) => e.id === r.evalId)?.name ?? r.evalId, String(items.find((e) => e.id === r.evalId)?.points ?? ''), r.grade, r.reason]) } },
      ]),
      { h: '약점과 판단' },
      { table: { head: ['ID', '회차', '관점', '약점', '손실 추정(점)', '수정 방향', '판단', '이유'], rows: d.weaknesses.map((w) => [w.id, String(w.round), w.perspective, w.text, String(Math.round((items.find((e) => e.id === w.evalId)?.points ?? 0) * w.lossRate * 100) / 100), w.modifiedDirection ?? w.direction, w.decision ?? '미결', w.reason ?? '']) } },
      { h: '약속 목록 (G4)' },
      { table: { head: ['항목', '값', '검산', '상태'], rows: (d.commitments ?? []).map((c) => [c.item, c.value, c.check, c.status ?? '미확정']) } },
    ], cards),
  );

  // 확인 필요 목록 (내부 문서 — 제출 본문이 아님)
  write('확인 필요 목록', `확인_필요_목록_v${v}.csv`, toCsv([['ID', '종류', '무엇을 확인', '왜 필요한가', '관련 카드', '관련 페이지', '상태', '입력 값'], ...d.checks.map((c) => [c.id, c.kind, c.content, c.reason, c.cardIds.join(' '), c.pageIds.join(' '), c.status, c.value ?? ''])], cards));

  // 제출 조건 최종 점검표
  const rc = ruleChecks({ rfp: d.rfp!, pages, cards, commitments: d.commitments, presentation });
  write(
    '제출 조건 최종 점검표',
    `제출조건_점검표_v${v}.csv`,
    toCsv([
      [`${bid.name} — 제출 조건 최종 점검표 (초안 v${v})`],
      [banner],
      ['구분', '항목', 'RFP 값', '원문 쪽수', '점검'],
      ...d.rfp!.conditions.filter((c) => c.group === '제출 조건' || c.group === '참가자격' || c.group === '일정').map((c) => [c.group, c.item, c.value ?? '미추출', c.page ?? '미추출', c.value === null ? '자료에서 찾지 못함 — 직접 확인' : '사람이 확인']),
      [],
      ['규칙 검사', '판정', '기준', '실제', '위치'],
      ...rc.map((r) => [r.item, r.verdict, r.standard ?? '기준값 없음', r.actual, r.pageIds.join(' ')]),
    ], cards),
  );

  // 발표 원고·예상 Q&A
  const total = presentation.sections.reduce((a, s) => a + s.minutes, 0);
  write(
    '발표 원고·예상 Q&A',
    `발표_원고_QnA_v${v}.docx`,
    await simpleDocx(`${bid.name} — 발표 원고·예상 Q&A`, banner, [
      { p: `발표 제한 시간: ${limit ? `${limit}분` : '미추출 (RFP에서 찾지 못함)'} / 원고 합계 ${total}분` },
      { table: { head: ['구간', '시간(분)', '핵심 메시지'], rows: presentation.sections.map((s) => [s.title, String(s.minutes), s.themeIds.join(', ')]) } },
      ...presentation.sections.flatMap((s, i) => [{ h: `${i + 1}. ${s.title} (${s.minutes}분)` }, { p: s.script }]),
      { h: '예상 Q&A' },
      ...presentation.qna.flatMap((q) => [{ p: `Q. ${q.q}` }, { p: `A. ${q.a}` }]),
    ], cards),
  );

  const deliverables: Deliverable[] = (Object.keys(files) as DeliverableKind[]).map((kind) => ({ kind, files: files[kind], createdAt: at, baseVersion: v, flags }));
  put(bidId, F.deliverables, deliverables);
  put(bidId, F.ruleChecks, rc);
  runLog(bidId, { event: 'output', files: Object.values(files).flat().map((f) => path.join('6_out', f)), external: false, flags });
  return deliverables;
}
