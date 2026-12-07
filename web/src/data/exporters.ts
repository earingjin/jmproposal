/**
 * A단계 예시 파일 생성 (FE-11, FE-12).
 * B단계에서는 백엔드(BE-10)가 실제 DOCX·PPTX를 만든다. 여기서는 Word·Excel에서 열리는 예시 파일을 만든다.
 * 원칙: 내부 메모는 넣지 않는다(P3), 성명은 마스킹한다(BE-13).
 */
import type { Bid, BidData, CheckItem, DeliverableKind, ProfileCard } from '../types';
import { fmt, lossOf, maskName } from './derive';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

export function download(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function checksCsv(checks: CheckItem[]) {
  return toCsv([['ID', '종류', '무엇을 확인', '왜 필요한가', '관련 카드', '관련 페이지', '상태', '입력 값'], ...checks.map((c) => [c.id, c.kind, c.content, c.reason, c.cardIds.join(' '), c.pageIds.join(' '), c.status, c.value ?? ''])]);
}

export function buildFile(kind: DeliverableKind, bid: Bid, d: BidData, cards: ProfileCard[], flags: string[]): { name: string; content: string; mime: string } {
  const banner = flags.length ? flags.map((f) => (f === '후보본' ? `후보본 — 미해결 ${d.checks.filter((c) => c.status === '미해결').length}건` : '추천안 기준 초안')).join(' · ') : '';
  const names = cards.filter((c) => c.type === '인력' && c.fields['성명']).map((c) => c.fields['성명']);
  const mask = (t: string) => names.reduce((s, n) => s.split(n).join(maskName(n)), t);
  const items = d.rfp?.evalItems ?? [];
  const head = `${bid.name} — ${kind} (예시 파일, 초안 v${bid.draftVersion}, ${fmt(new Date().toISOString())})`;
  switch (kind) {
    case '사업제안서 (DOCX·PPTX)': {
      const pages = (d.pages ?? []).map((p, i) => {
        const body = p.kind === '조견표'
          ? `<table border="1" cellpadding="4"><tr><th>평가항목</th><th>배점</th><th>쪽</th></tr>${(d.outline ?? []).map((o) => { const e = items.find((x) => x.id === o.evalId); const nums = (d.pages ?? []).map((pp, j) => (pp.evalId === o.evalId ? j + 1 : 0)).filter(Boolean); return `<tr><td>${esc(e?.name ?? '')}</td><td>${e?.points}</td><td>${nums[0]}–${nums[nums.length - 1]}</td></tr>`; }).join('')}</table>`
          : p.body.map((b) => `<p>${esc(mask(b.text))}</p>`).join('');
        return `<div style="page-break-after:always"><p style="color:#888">${i + 1}쪽</p><h2>${esc(mask(p.headline))}</h2>${body}</div>`;
      }).join('');
      const html = `<html><head><meta charset="utf-8"><title>${esc(bid.name)}</title></head><body style="font-family:'Malgun Gothic'">${banner ? `<p style="color:#c00;font-weight:bold">[${esc(banner)}]</p>` : ''}<h1>${esc(bid.name)}</h1><p>제안사: 제이엠커리어 · A단계 예시 파일</p>${pages}</body></html>`;
      return { name: `${bid.name}_제안서_예시.doc`, content: html, mime: 'application/msword' };
    }
    case '평가항목 조견표':
      return { name: '평가항목_조견표_예시.csv', mime: 'text/csv', content: toCsv([[head], [banner], ['평가항목', '배점', '대응 페이지'], ...(d.outline ?? []).map((o) => { const e = items.find((x) => x.id === o.evalId); return [e?.name, e?.points, (d.pages ?? []).filter((p) => p.evalId === o.evalId).map((p) => p.id).join(' ')]; })]) };
    case '요구사항 대응표':
      return { name: '요구사항_대응표_예시.csv', mime: 'text/csv', content: toCsv([[head], [banner], ['요구 ID', '구분', '요구사항', '원문 쪽수', '대응 페이지'], ...(d.rfp?.requirements ?? []).map((r) => [r.id, r.type, r.text, r.page ?? '미추출', (d.pages ?? []).filter((p) => p.reqIds.includes(r.id)).map((p) => p.id).join(' ') || '누락'])]) };
    case '전략 결정서': {
      const sel = d.strategies?.find((s) => s.id === (d.selectedStrategyId ?? d.draftBasisStrategyId));
      const g3 = d.decisions.filter((x) => x.gate === 'G3');
      const txt = [head, banner, '', `기준 전략: ${sel?.name}${d.selectedStrategyId ? ' (G3 선택)' : ' (추천안 — G3 미선택)'}`, `핵심 메시지: ${sel?.message}`, '', '[핵심 메시지]', ...(d.themes ?? []).map((t) => `${t.id}: ${t.problem} → ${t.solution} → 증거 ${t.evidenceCardIds.join(', ')}`), '', '[G3 결정 이력]', ...g3.map((x) => `${fmt(x.at)} ${x.who}: ${x.what} — ${x.why}`), '', '※ 이 결정서는 사내 공식 결재를 대체하지 않습니다.'].join('\r\n');
      return { name: '전략_결정서_예시.txt', mime: 'text/plain', content: '﻿' + txt };
    }
    case '모의 평가서':
      return { name: '모의_평가서_예시.csv', mime: 'text/csv', content: toCsv([[head], ['수정 우선순위를 정하는 내부 지표이며 실제 점수나 수주 가능성의 예측이 아님'], ['회차', '관점', '평가항목', '등급', '이유'], ...(d.mockEval ?? []).map((r) => [r.round, r.perspective, items.find((e) => e.id === r.evalId)?.name, r.grade, r.reason]), [], ['약점 ID', '관점', '약점', '손실 추정(점)', '판단', '이유'], ...d.weaknesses.map((w) => [w.id, w.perspective, w.text, lossOf(w, items), w.decision ?? '미결', w.reason ?? ''])]) };
    case '확인 필요 목록':
      return { name: '확인_필요_목록_예시.csv', mime: 'text/csv', content: checksCsv(d.checks) };
    case '제출 조건 최종 점검표':
      return { name: '제출조건_점검표_예시.csv', mime: 'text/csv', content: toCsv([[head], [banner], ['구분', '항목', '값', '원문 쪽수'], ...(d.rfp?.conditions ?? []).map((c) => [c.group, c.item, c.value ?? '미추출', c.page ?? '미추출'])]) };
    case '발표 원고·예상 Q&A': {
      const p = d.presentation;
      const total = p?.sections.reduce((a, s) => a + s.minutes, 0) ?? 0;
      const txt = [head, banner, '', `발표 제한 시간: ${d.rfp?.conditions.find((c) => c.id === 'C-PT-TIME')?.value ?? '미추출'} / 원고 합계 ${total}분`, '', ...(p?.sections ?? []).map((s, i) => `${i + 1}. ${s.title} (${s.minutes}분)\r\n   ${s.script}`), '', '[예상 Q&A]', ...(p?.qna ?? []).map((q) => `Q. ${q.q}\r\nA. ${q.a}`)].join('\r\n');
      return { name: '발표_원고_예시.txt', mime: 'text/plain', content: '﻿' + txt };
    }
  }
}

