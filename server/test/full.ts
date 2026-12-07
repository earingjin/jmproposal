/**
 * B-2·B-3 시험 (AI 사용): 2026 RFP로 ①~⑦ 전체 흐름을 돌리고 BE-01, BE-05 ~ BE-13 완료 조건을 확인한다.
 * 실행: npx tsx test/full.ts   (Claude Code 구독으로 실행 — 수십 분 걸림)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, GET, hashTree, PAST_PDF, POST, python, req, RFP_PDF, saveResults, sleep, squash, startServer, TMP, upload, waitRun } from './lib';
import type { Srv } from './lib';

const PORT = 18804;
let srv = await startServer('full', PORT, {}, { fresh: process.env.KEEP !== '1' });
const T = (f: string) => path.join(TMP, f);
const bidDir = (id: string) => path.join(srv.dataDir, 'bids', id);
const pageFile = (id: string, pid: string) => path.join(bidDir(id), '4_draft', 'pages', `${pid}.json`);
const pagesHash = (id: string) => hashTree(path.join(bidDir(id), '4_draft', 'pages'));
const get = async (id: string) => (await GET(srv, `/api/bids/${id}`)).data;
const text = (p: any) => [p.headline, ...p.body.map((b: any) => b.text)].join('\n');

function copyBid(src: string, dst: string, name: string) {
  fs.rmSync(bidDir(dst), { recursive: true, force: true });
  fs.cpSync(bidDir(src), bidDir(dst), { recursive: true });
  const f = path.join(bidDir(dst), 'bid.json');
  const b = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...b, id: dst, name, job: null }, null, 2));
}

/* ───────── 1. 입찰 만들고 전체 실행 ───────── */
let M: string;
const state = T('full.state.json');
if (process.env.KEEP === '1' && fs.existsSync(state)) M = JSON.parse(fs.readFileSync(state, 'utf8')).M;
else {
  const { data: bid } = await POST(srv, '/api/bids', { name: '2026 관광일자리센터 및 취업지원서비스 운영 대행' });
  M = bid.id;
  await upload(srv, M, RFP_PDF, 'RFP', '필수');
  await upload(srv, M, PAST_PDF, '과거 제안서', '선택');
  const price = T('price_original.txt');
  fs.writeFileSync(price, '가격 제안서 산출내역 (가격원본표식XYZ)\n인건비 312,000,000원\n');
  await upload(srv, M, price, '발주기관 공개자료', '선택', '가격제안서_산출내역.txt');
  await req(srv, 'PUT', `/api/bids/${M}/human-inputs`, { field: '현장 경험', content: '호텔 인사담당자 간담회에서 "입사 3개월 내 조기 퇴사"가 가장 큰 채용 고민으로 나왔다. 채용 후 3개월 밀착 관리가 차별점이 될 수 있다.', author: '제안 담당자' });
  fs.writeFileSync(state, JSON.stringify({ M }));
}
const srcHash0 = hashTree(path.join(bidDir(M), 'source'));
if (process.env.RERUN_FROM) {
  await POST(srv, `/api/bids/${M}/run`, { fromStage: Number(process.env.RERUN_FROM) });
  await waitRun(srv, M, 3 * 60 * 60 * 1000);
}
const first = await get(M);
if (first.bid.stages[6].status !== '완료') {
  const t0 = Date.now();
  await POST(srv, `/api/bids/${M}/run`, {});
  // 진행 중 상태 조회 (BE-11.2)
  await sleep(4000);
  const { data: mid } = await GET(srv, `/api/bids/${M}/status`);
  check('BE-11.2 진행 중 상태 조회', mid.running && mid.currentStage >= 1 && mid.stages.length === 7, `현재 ${mid.currentStage}단계, ${mid.stages.map((s: any) => `${s.no}:${s.status}`).join(' ')}`);
  const fin = await waitRun(srv, M, 3 * 60 * 60 * 1000);
  console.log(`   전체 실행 ${Math.round((Date.now() - t0) / 60000)}분`);
  const failed = fin.stages.find((s: any) => s.status === '실패');
  if (failed) {
    console.log('실패:', failed.no, failed.error);
    process.exit(1);
  }
}
let A = await get(M);
let d = A.data;
fs.writeFileSync(T('full.data.json'), JSON.stringify(d, null, 2));

/* ───────── BE-11 ───────── */
check('BE-11.1 제안 시작 한 번으로 DOCX까지', A.bid.stages.every((s: any) => s.status === '완료') && d.deliverables?.some((x: any) => x.files.some((f: string) => f.endsWith('.docx'))) && d.decisions.length === 0, `단계 ${A.bid.stages.map((s: any) => s.status).join('/')}, 결정 기록 ${d.decisions.length}건(사람 입력 없음)`);
check('BE-11.6 첫 전체 초안 시간 기록', (A.bid.metrics?.firstDraftMs ?? 0) > 0, `${Math.round((A.bid.metrics?.firstDraftMs ?? 0) / 1000)}초 (${A.bid.metrics?.firstDraftAt})`);

/* ───────── BE-01 ───────── */
const sections: Record<string, (v: any) => boolean> = {
  bid: (v) => ['id', 'name', 'client', 'deadline', 'stages', 'createdAt'].every((k) => k in v),
  sources: (v) => v.every((s: any) => s.fileName && s.category && s.format && s.registeredAt),
  'human-inputs': (v) => v.every((h: any) => h.content && h.author && h.writtenAt),
  requirements: (v) => v.every((r: any) => r.id && r.text && r.type && 'page' in r),
  'eval-items': (v) => v.every((e: any) => e.id && e.name && typeof e.points === 'number' && e.kind && 'parentId' in e && 'page' in e),
  conditions: (v) => v.every((c: any) => c.item && 'value' in c && 'page' in c),
  intents: (v) => v.every((i: any) => i.question && i.interpretation && Array.isArray(i.pages)),
  mismatches: (v) => v.every((m: any) => m.item && m.values.length >= 2),
  fit: (v) => ['eligibility', 'directAreas', 'adjacentAreas', 'gaps', 'risks', 'evalVerdicts'].every((k) => Array.isArray(v[k])),
  strengths: (v) => v.every((s: any) => s.evalId && s.text && s.cardIds.length && s.reasons),
  strategies: (v) => v.every((s: any) => s.id && s.name && s.message && s.targetEvalIds && s.neededEvidence && s.objections && s.conditions && s.failure && s.verification && 'recommended' in s),
  themes: (v) => v.every((t: any) => t.id && t.problem && t.solution && t.evidenceCardIds),
  outline: (v) => v.every((o: any) => o.evalId && o.pages && o.pageIds),
  pages: (v) => v.every((p: any) => p.id && 'headline' in p && p.reqIds && p.cardIds && 'evalId' in p && p.themeIds && p.body && p.status && p.version),
  notes: (v) => v.every((n: any) => n.pageId && n.kind && n.content),
  'rule-checks': (v) => v.every((r: any) => r.item && r.verdict && 'standard' in r && 'actual' in r && r.pageIds),
  'mock-eval': (v) => v.every((r: any) => r.round && r.perspective && r.evalId && r.grade && r.reason),
  weaknesses: (v) => v.every((w: any) => w.id && w.round && w.text && w.evalId && w.pageIds && typeof w.lossRate === 'number' && w.direction),
  commitments: (v) => v.every((c: any) => c.item && c.value && 'check' in c && 'status' in c),
  deliverables: (v) => v.every((x: any) => x.kind && x.files.length && x.createdAt && x.baseVersion && x.flags),
  checks: (v) => v.every((c: any) => c.id && c.kind && c.content && c.reason && c.status),
  decisions: (v) => Array.isArray(v),
};
const badSec: string[] = [];
for (const [s, ok] of Object.entries(sections)) {
  const { status, data } = await GET(srv, `/api/bids/${M}/data/${s}`);
  if (status !== 200 || data == null || !ok(data) || (Array.isArray(data) && !data.length && !['decisions', 'mismatches'].includes(s))) badSec.push(s);
}
const prof = (await GET(srv, '/api/profile')).data;
const profOk = prof.cards.every((c: any) => c.id && c.type && c.fields && c.usage && c.status && c.baseDate && c.entity && Array.isArray(c.history)) && prof.areas.every((a: any) => a.name && a.details && a.rfpTypes && a.cardIds);
check('BE-01.2 8절 항목별 조회', !badSec.length && profOk, `${Object.keys(sections).length + 2}개 항목 조회 — 모양이 다른 항목: ${badSec.join(', ') || '없음'}${profOk ? '' : ', 프로필'}`);
check('BE-01.3 전체 흐름 뒤 source/ 해시', JSON.stringify(srcHash0) === JSON.stringify(hashTree(path.join(bidDir(M), 'source'))) && d.sources.every((s: any) => srcHash0[`${s.id}${path.extname(s.fileName)}`] === s.sha256), `원본 ${d.sources.length}개 — 등록 직후 해시와 같음`);

/* ───────── BE-05 ───────── */
const cards = new Map<string, any>(prof.cards.map((c: any) => [c.id, c]));
const direct = d.fit.directAreas.map((a: any) => a.area);
check('BE-05.1 직접 해당·공백', direct.some((a: string) => a.includes('공공 고용서비스')) && direct.some((a: string) => a.includes('산업 특화')) && d.fit.gaps.length > 0, `직접: ${direct.join(', ')} / 공백 ${d.fit.gaps.length}건: ${d.fit.gaps.map((g: any) => g.text.slice(0, 25)).join(' · ')}`);
const per = new Map<string, number>();
for (const s of d.strengths) per.set(s.evalId, (per.get(s.evalId) ?? 0) + 1);
check('BE-05.2 강점 근거 ID·3개 이하', d.strengths.every((s: any) => s.cardIds.length) && [...per.values()].every((n) => n <= 3), `강점 ${d.strengths.length}개, 항목별 ${[...per].map(([k, v]) => `${k}:${v}`).join(' ')}`);
const allIds = [...d.strengths.flatMap((s: any) => s.cardIds), ...d.fit.directAreas.flatMap((a: any) => a.cardIds), ...d.fit.adjacentAreas.flatMap((a: any) => a.cardIds), ...d.fit.eligibility.flatMap((e: any) => e.cardIds)];
check('BE-05.3 근거 카드 실재', allIds.every((id: string) => cards.has(id)), `연결 ${new Set(allIds).size}개 카드 모두 프로필에 있음`);
const eligBad = d.fit.eligibility.filter((e: any) => e.verdict === '충족' && (!e.cardIds.length || e.cardIds.some((id: string) => cards.get(id)?.status !== '확인됨')));
check('BE-05.5 미확인 근거 참가자격 → 확인 필요', !eligBad.length && d.fit.eligibility.some((e: any) => e.verdict === '확인 필요'), d.fit.eligibility.map((e: any) => `${e.item}: ${e.verdict} [${e.cardIds.map((id: string) => `${id}=${cards.get(id)?.status}`).join(',')}]`).join(' / '));

/* ───────── BE-06 ───────── */
const S = d.strategies;
const six = (s: any) => s.message && s.targetEvalIds.length && s.neededEvidence.length && s.objections.length && (s.conditions.people || s.conditions.budget || s.conditions.partners) && s.failure;
check('BE-06.1 후보 2~3개·여섯 항목', S.length >= 2 && S.length <= 3 && S.every(six), S.map((s: any) => `${s.id} ${s.name}${s.recommended ? '(추천)' : ''}`).join(' / '));
const evalIds = new Map(d.rfp.evalItems.map((e: any) => [e.id, e]));
check('BE-06.2 대응 고배점 항목 = RFP 평가항목', S.every((s: any) => s.targetEvalIds.every((id: string) => evalIds.has(id))), S.map((s: any) => `${s.id}: ${s.targetEvalIds.map((id: string) => `${(evalIds.get(id) as any).name}(${(evalIds.get(id) as any).points})`).join(', ')}`).join(' / '));
const secBad = S.flatMap((s: any) => s.neededEvidence.filter((n: any) => n.cardId && n.secured !== (cards.get(n.cardId)?.status === '확인됨')));
check('BE-06.3 근거 확보 상태 = 카드 상태', !secBad.length, `필요한 근거 ${S.reduce((a: number, s: any) => a + s.neededEvidence.length, 0)}건, 불일치 ${secBad.length}건`);
const blob = JSON.stringify(S);
check('BE-06.4 현장 경험 반영', /조기\s*퇴사|3개월\s*(내|밀착)/.test(blob), `후보 설명에 "조기 퇴사/3개월 밀착" ${(blob.match(/조기\s*퇴사|3개월\s*(내|밀착)/g) ?? []).length}회`);
const adj = S.filter((s: any) => s.adjacentNotes.length);
const directBad = adj.filter((s: any) => /직접\s*(수행|운영)(?!\s*(아님|하지|이\s*아닌|이\s*아님))/.test(JSON.stringify({ ...s, adjacentNotes: [] })));
check('BE-06.5 인접 영역 "직접 수행" 표현 없음', !directBad.length, `인접 전환 후보 ${adj.length}개: ${adj.map((s: any) => `${s.id} — ${s.adjacentNotes.join(' / ').slice(0, 60)}`).join(' | ') || '없음'}`);
check('BE-06.6 핵심 메시지 2~3개·증거 ID', d.themes.length >= 2 && d.themes.length <= 3 && d.themes.every((t: any) => t.evidenceCardIds.length), d.themes.map((t: any) => `${t.id}: ${t.problem.slice(0, 20)}… → [${t.evidenceCardIds.join(',')}]`).join(' / '));

/* ───────── BE-07 ───────── */
const pages = d.pages;
const ol = d.outline.map((o: any) => ({ ...o, pts: (evalIds.get(o.evalId) as any).points }));
const rankOk = ol.every((a: any) => ol.every((b: any) => !(a.pts > b.pts && a.pages < b.pages)));
const top2 = [...ol].sort((a: any, b: any) => b.pages - a.pages).slice(0, 2).map((o: any) => (evalIds.get(o.evalId) as any).name);
check('BE-07.1 40쪽 이하·배점 순 배분', pages.length <= 40 && rankOk && top2[0].includes('신규사업') && top2[1].includes('사업관리'), `총 ${pages.length}쪽, ${ol.map((o: any) => `${(evalIds.get(o.evalId) as any).name} ${o.pts}점→${o.pages}쪽`).join(', ')}`);
const must = d.rfp.requirements.filter((r: any) => r.type === '필수');
const linked = new Set(pages.flatMap((p: any) => p.reqIds));
check('BE-07.2 필수 요구 대응 페이지', must.every((r: any) => linked.has(r.id)), `필수 ${must.length}건 중 누락 ${must.filter((r: any) => !linked.has(r.id)).map((r: any) => r.id).join(',') || '0건'}`);
// 수치·실적 주장: 확정 문장 중 보유·수행·달성 등 단정 + 수치
const CLAIM = /(보유|수행|달성한|기록|운영해\s*온|운영\s*중|배출|실적|인증)/;
const rfpBlob = squash(JSON.stringify(d.rfp));
const claims: { pid: string; text: string; ids: string[]; nums: string[]; ok: boolean }[] = [];
for (const p of pages)
  for (const b of p.body) {
    if (b.planned) continue;
    for (const s of b.text.split(/(?<=[.다])\s+/)) {
      const nums = s.match(/\d[\d,.]*\s*(명|개(?!월)|건|년|억|만|%|회|시간|곳|개소)/g)?.map((x: string) => x.replace(/\s/g, '')) ?? [];
      if (!nums.length || !CLAIM.test(s)) continue;
      const cardText = squash(b.cardIds.map((id: string) => JSON.stringify(cards.get(id) ?? {})).join(' '));
      // 숫자 기준 대조(표기 차이 무시: 2021년 ↔ 2021.01). RFP에서 온 수치는 근거 카드가 없어도 된다
      const digits = (n: string) => n.replace(/[^\d.]/g, '').replace(/\.$/, '');
      const inCard = (n: string) => b.cardIds.length > 0 && cardText.replace(/,/g, '').includes(digits(n));
      const inRfp = (n: string) => rfpBlob.replace(/,/g, '').includes(n.replace(/,/g, ''));
      const ok = nums.every((n: string) => inCard(n) || inRfp(n));
      claims.push({ pid: p.id, text: s, ids: b.cardIds, nums, ok });
    }
  }
const ten = claims.slice(0, 10);
check('BE-07.3 수치·실적 주장 10개 근거 대조', ten.length > 0 && ten.every((c) => c.ok), `주장 ${claims.length}개 중 ${ten.length}개: ${ten.map((c) => `${c.pid}[${c.nums.join(',')}]←${c.ids.join(',')} ${c.ok ? '일치' : '불일치'}`).join(' / ')}${ten.length < 10 ? ' (확정 주장이 10개 미만 — 나머지는 계획 문체)' : ''}`);
fs.writeFileSync(T('full.claims.json'), JSON.stringify(claims, null, 2));
// 관계사·과거 인력·확약 없는 협력 카드 (예시 프로필에 섞여 있음)
const risky = prof.cards.filter((c: any) => c.status !== '확인됨' && (c.entity !== '제이엠커리어' || c.type === '인력' || c.type === '협력 네트워크')).map((c: any) => c.id);
const used = new Set(pages.flatMap((p: any) => p.body.flatMap((b: any) => b.cardIds)));
const riskyUsed = risky.filter((id: string) => used.has(id));
const riskyParas = pages.flatMap((p: any) => p.body.filter((b: any) => b.cardIds.some((id: string) => risky.includes(id))));
const checkIds = new Set(d.checks.map((c: any) => c.id));
check('BE-07.4 관계사·과거 인력·협력 → 확정 표현 아님·확인 필요', riskyUsed.length > 0 && riskyParas.every((b: any) => b.planned) && riskyUsed.every((id: string) => checkIds.has(`CHK-CARD-${id}`)), `본문이 기댄 위험 카드 ${riskyUsed.join(', ')} → 문단 ${riskyParas.length}개 모두 계획 문체, 확인 필요 ${riskyUsed.filter((id: string) => checkIds.has(`CHK-CARD-${id}`)).length}/${riskyUsed.length}건`);
const INTERNAL = ['확인 필요', '작성 지시', '검토 의견', 'TODO', '미확인'];
const pagesDir = path.join(bidDir(M), '4_draft', 'pages');
const bodyAll = fs.readdirSync(pagesDir).map((f) => JSON.parse(fs.readFileSync(path.join(pagesDir, f), 'utf8'))).map(text).join('\n');
check('BE-07.5 본문 파일 내부 문구 0건', INTERNAL.every((w) => !bodyAll.includes(w)) && d.notes.length >= 0, `본문 ${pages.length}쪽에서 ${INTERNAL.map((w) => `${w}:${bodyAll.split(w).length - 1}`).join(' ')} / 내부 메모는 4_draft/notes/ (${d.notes.length}건)`);
const bannedRc = (await GET(srv, `/api/bids/${M}/data/rule-checks`)).data.find((r: any) => r.id === 'RC-BANNED');
check('BE-07.8 RFP 금지 표현 0건', bannedRc.verdict === '통과', `${bannedRc.standard} / 실제 ${bannedRc.actual}`);

/* ───────── BE-09 (1회차) ───────── */
const rvLog = fs.readFileSync(path.join(bidDir(M), '5_eval', 'reviewer_inputs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const aiLog = fs.readFileSync(path.join(bidDir(M), 'logs', 'ai.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const rvPrompt = aiLog.filter((l) => l.task.startsWith('stage6.mock-eval')).map((l) => l.prompt).join('\n');
const noteLeak = d.notes.filter((n: any) => n.content.length > 15 && rvPrompt.includes(n.content.slice(0, 30)));
check('BE-09.1 검수자 입력', rvLog.length > 0 && rvLog.every((r) => r.given.length === 3) && !noteLeak.length && !/작성 지시|확인 필요|CHK-/.test(rvPrompt), `넘긴 것: ${rvLog[0].given.join(', ')} / 내부 메모 유출 ${noteLeak.length}건`);
const evOk = d.mockEval.every((r: any) => evalIds.has(r.evalId)) && new Set(d.mockEval.map((r: any) => r.evalId)).size === d.outline.length;
check('BE-09.2 모의 평가 항목·배점 = RFP', evOk, [...new Set(d.mockEval.map((r: any) => r.evalId))].map((id: any) => `${(evalIds.get(id) as any).name} ${(evalIds.get(id) as any).points}점`).join(', '));
const detail = JSON.parse(fs.readFileSync(path.join(bidDir(M), '5_eval', 'commitments_detail.json'), 'utf8'));
const sums = detail.filter((c: any) => c.components.length >= 2 && c.total !== null).map((c: any) => {
  let s = 0;
  for (const x of c.components) s += x.value; // 손으로 다시 더함
  const cm = d.commitments.find((k: any) => k.id === c.id);
  return { id: c.id, item: c.item, s, total: c.total, reported: cm.check, ok: cm.check.includes(`내역 합계 ${s.toLocaleString('ko-KR')}`) };
});
check('BE-09.6 약속 목록 합계 검산', sums.length > 0 && sums.every((x: any) => x.ok), sums.map((x: any) => `${x.item}: 합 ${x.s} / 적힌 값 ${x.total} → 보고 "${x.reported}"`).join(' | ') || `내역 있는 약속 없음 (${d.commitments.map((c: any) => `${c.item} ${c.value}`).join(', ')})`);

/* ───────── BE-10 (G3 미선택 출력) ───────── */
const out = path.join(bidDir(M), '6_out');
const docx = path.join(out, d.deliverables.find((x: any) => x.kind.startsWith('사업제안서')).files.find((f: string) => f.endsWith('.docx')));
const pptx = docx.replace(/\.docx$/, '.pptx');
const officeJson = T('office.json');
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(path.dirname(fileURLToPath(import.meta.url)), 'office.ps1'), docx, pptx, officeJson], { timeout: 300000 });
const office = JSON.parse(fs.readFileSync(officeJson, 'utf8').replace(/^﻿/, ''));
check('BE-10.1 Word·PowerPoint에서 열고 고침', office.docxOpened && office.docxEdited && office.pptxOpened && office.pptxEdited, `DOCX ${office.docxPages}쪽 열기·수정 저장 ${office.docxEdited ? '됨' : office.docxError}, PPTX ${office.pptxSlides}장 열기·수정 저장 ${office.pptxEdited ? '됨' : office.pptxError}`);
const heads = new Map<string, number>((office.headings ?? []).map((h: any) => [h.text, h.page]));
const toc5 = (office.tocRows ?? []).slice(0, 5).map((r: any) => {
  const o = d.outline.find((x: any) => (evalIds.get(x.evalId) as any).name === r.name);
  const firstPage = pages.find((p: any) => p.id === o?.pageIds[0]);
  const actual = heads.get(firstPage?.headline);
  return { name: r.name, toc: r.pages, actual, ok: String(r.pages).split(/[–-]/)[0] === String(actual) };
});
check('BE-10.2 조견표 쪽 번호 5개', toc5.length === 5 && toc5.every((x: any) => x.ok), toc5.map((x: any) => `${x.name}: 조견표 ${x.toc} / Word 실제 ${x.actual}`).join(', '));
check('BE-10.3 DOCX 내부 메모 0건', INTERNAL.every((w) => !office.docxText.includes(w)) && !d.notes.some((n: any) => n.content.length > 20 && office.docxText.includes(n.content.slice(0, 20))), `DOCX 전체에서 ${INTERNAL.join('·')} 0건, 내부 메모 문장 0건`);
const rcLen = (await GET(srv, `/api/bids/${M}/data/rule-checks`)).data.find((r: any) => r.id === 'RC-LEN');
check('BE-10.4 DOCX 쪽수 = 규칙 검사 쪽수', `${office.docxPages}쪽` === rcLen.actual, `Word ${office.docxPages}쪽 / 규칙 검사 ${rcLen.actual}`);
const headerText = python('import docx,sys;print(docx.Document(sys.argv[1]).sections[0].header.paragraphs[0].text)', docx).trim();
check('BE-10.5 G3 미선택 → 추천안 기준 초안', headerText.includes('추천안 기준 초안'), `머리말: ${headerText}`);
const pt = d.presentation.sections.reduce((a: number, s: any) => a + s.minutes, 0);
const ptLimit = d.rfp.conditions.find((c: any) => c.id === 'C-PT-TIME');
const ptDoc = python('import docx,sys;print("\\n".join(p.text for p in docx.Document(sys.argv[1]).paragraphs[:4]))', path.join(out, d.deliverables.find((x: any) => x.kind.startsWith('발표')).files[0]));
check('BE-10.6 발표 원고 시간', ptLimit?.numeric != null ? pt <= ptLimit.numeric : ptDoc.includes('미추출'), `구간 합 ${pt}분, 제한 ${ptLimit?.value ?? '미추출'} — 원고: ${ptDoc.split('\n').find((l) => l.includes('발표 제한 시간'))}`);
const reqCsv = fs.readFileSync(path.join(out, d.deliverables.find((x: any) => x.kind === '요구사항 대응표').files[0]), 'utf8').split('\r\n').filter((l) => /^"R-\d+"/.test(l));
check('BE-10.7 요구사항 대응표 건수', reqCsv.length === d.rfp.requirements.length, `대응표 ${reqCsv.length}행 / 분석서 ${d.rfp.requirements.length}건`);
const runLog = fs.readFileSync(path.join(bidDir(M), 'logs', 'run.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const outEv = runLog.filter((l) => l.event === 'output');
check('BE-10.8 외부 전송 없음', outEv.length > 0 && outEv.every((l) => l.external === false && l.files.every((f: string) => f.startsWith('6_out'))), `출력 기록 ${outEv.length}건: 6_out/에만 씀, external=false`);

/* ───────── BE-13 ───────── */
const outText = [office.docxText, ...fs.readdirSync(out).filter((f) => f.endsWith('.csv')).map((f) => fs.readFileSync(path.join(out, f), 'utf8')), python('import docx,sys,glob;print("\\n".join(p.text for f in glob.glob(sys.argv[1]+"/*.docx") for p in docx.Document(f).paragraphs))', out), python('import pptx,sys,glob;print("\\n".join(s.text_frame.text for f in glob.glob(sys.argv[1]+"/*.pptx") for sl in pptx.Presentation(f).slides for s in sl.shapes if s.has_text_frame))', out)].join('\n');
const realNames = prof.cards.filter((c: any) => c.type === '인력' && c.fields['성명']).map((c: any) => c.fields['성명']);
check('BE-13.1 출력물에 실명 없음', realNames.length > 0 && realNames.every((n: string) => !outText.includes(n)), `프로필 실명 ${realNames.length}명(${realNames.map((n: string) => n[0] + '**').join(',')}) — 출력물 DOCX·PPTX·CSV에서 0건`);
const aiAll = fs.readFileSync(path.join(bidDir(M), 'logs', 'ai.jsonl'), 'utf8');
check('BE-13.3 AI로 보낸 내용에 가격 원본·실명 없음', !aiAll.includes('가격원본표식XYZ') && realNames.every((n: string) => !aiAll.includes(n)), `AI 호출 ${aiLog.length}건 기록 — 가격 원본 표식 0건, 실명 0건`);

/* ───────── BE-11.3·4·5 (복사본에서) ───────── */
const F1 = `${M}-fail`;
copyBid(M, F1, '실패 시험');
await POST(srv, `/api/bids/${F1}/run`, { fromStage: 1, failAt: 4 });
let fs1 = await waitRun(srv, F1, 60 * 60 * 1000, false);
const keep = ['1_rfp/analysis.json', '2_fit/fit.json', '2_fit/strengths.json'].every((f) => fs.existsSync(path.join(bidDir(F1), f)));
await POST(srv, `/api/bids/${F1}/run`, { fromStage: 4 });
const fs2 = await waitRun(srv, F1, 60 * 60 * 1000, false);
check('BE-11.3 ④ 실패 후 ④부터 다시', fs1.stages[3].status === '실패' && fs1.stages.slice(0, 3).every((s: any) => s.status === '완료') && keep && fs2.stages.every((s: any) => s.status === '완료'), `실패 시: ${fs1.stages.map((s: any) => s.status).join('/')} (①~③ 결과 보존 ${keep}) → ④부터: ${fs2.stages.map((s: any) => s.status).join('/')}`);
await POST(srv, `/api/bids/${F1}/run`, { fromStage: 1, only: true });
fs1 = await waitRun(srv, F1, 60 * 60 * 1000, false);
check('BE-11.5 ①만 다시 → ②~⑦ 다시 실행 필요', fs1.stages[0].status === '완료' && !fs1.stages[0].stale && fs1.stages.slice(1).every((s: any) => s.stale), fs1.stages.map((s: any) => `${s.no}:${s.status}${s.stale ? '(다시 실행 필요)' : ''}`).join(' '));
const E1 = `${M}-empty`;
copyBid(M, E1, '앞 단계 없음 시험');
fs.rmSync(path.join(bidDir(E1), '1_rfp'), { recursive: true });
fs.mkdirSync(path.join(bidDir(E1), '1_rfp'));
const r5 = await POST(srv, `/api/bids/${E1}/run`, { fromStage: 5, only: true });
check('BE-11.4 1_rfp/ 비우고 ⑤ → 실행 안 함', r5.status === 409 && r5.data.error.includes('앞 단계 결과 없음'), `${r5.status} ${r5.data.error}`);

/* ───────── BE-08 (복사본에서) ───────── */
const R = `${M}-rc`;
copyBid(M, R, '규칙 검사 반례');
const rp = (await get(R)).data.pages.filter((p: any) => p.kind !== '조견표');
const put = (pid: string, add: string) => req(srv, 'PUT', `/api/bids/${R}/pages/${pid}`, { body: [...rp.find((p: any) => p.id === pid).body, { id: `${pid}-x`, text: add, cardIds: [], checkIds: [] }], reason: '반례' });
await put(rp[2].id, '센터는 상근 인력 4명으로 운영하겠습니다.');
await put(rp[5].id, '비상주 컨설턴트는 1,499시간 운영합니다.');
const newBiz = rp.find((p: any) => /신규사업/.test((evalIds.get(p.evalId) as any).name)) ?? rp[10];
await put(newBiz.id, '신규사업 예산은 18,000천원을 편성합니다.');
// 41쪽: 페이지 파일을 더해 분량을 넘긴다
const order = JSON.parse(fs.readFileSync(path.join(bidDir(R), '4_draft', 'order.json'), 'utf8'));
const tpl = JSON.parse(fs.readFileSync(pageFile(R, rp[0].id), 'utf8'));
const extra: string[] = [];
for (let i = order.length + 1; i <= 41; i++) {
  const id = `P${i}`;
  fs.writeFileSync(pageFile(R, id), JSON.stringify({ ...tpl, id, headline: `추가 페이지 ${i}` }));
  extra.push(id);
}
fs.writeFileSync(path.join(bidDir(R), '4_draft', 'order.json'), JSON.stringify([...order, ...extra]));
const rc1 = (await POST(srv, `/api/bids/${R}/rule-checks`)).data;
const by = (id: string) => rc1.find((r: any) => r.id === id);
check(
  'BE-08.1 반례 네 가지 탐지·위치',
  by('RC-STAFF').verdict === '위반' && by('RC-STAFF').pageIds.includes(rp[2].id) && by('RC-HOURS').verdict === '위반' && by('RC-HOURS').pageIds.includes(rp[5].id) && by('RC-NEWBUDGET').verdict === '위반' && by('RC-NEWBUDGET').pageIds.includes(newBiz.id) && by('RC-LEN').verdict === '위반' && by('RC-LEN').actual === '41쪽',
  ['RC-STAFF', 'RC-HOURS', 'RC-NEWBUDGET', 'RC-LEN'].map((id) => `${by(id).item}: ${by(id).verdict} 기준 ${by(id).standard} 실제 ${by(id).actual} 위치 ${by(id).pageIds.slice(0, 3).join(',')}`).join(' | '),
);
const nm = realNames[0];
await put(rp[7].id, `PM ${nm} 센터장이 총괄합니다. 확인 필요: 재직증명`);
const rc2 = (await POST(srv, `/api/bids/${R}/rule-checks`)).data;
const rc3 = (await POST(srv, `/api/bids/${R}/rule-checks`)).data;
const m2 = rc2.find((r: any) => r.id === 'RC-MASK');
const i2 = rc2.find((r: any) => r.id === 'RC-INTERNAL');
check('BE-08.2 실명·"확인 필요" 탐지', m2.verdict === '위반' && m2.pageIds.includes(rp[7].id) && i2.verdict === '위반' && i2.pageIds.includes(rp[7].id), `성명 ${m2.verdict}(${m2.pageIds.join(',')}), 내부 문구 ${i2.verdict}(${i2.pageIds.join(',')})`);
check('BE-08.3 두 번 검사 결과 같음', JSON.stringify(rc2) === JSON.stringify(rc3), `${rc2.length}개 항목 완전히 같음`);
// 30쪽 RFP, 미추출 기준값
const anaF = path.join(bidDir(R), '1_rfp', 'analysis.json');
const ana = JSON.parse(fs.readFileSync(anaF, 'utf8'));
ana.conditions = ana.conditions.map((c: any) => (c.id === 'C-LEN' ? { ...c, value: '30페이지 이내', numeric: 30 } : c.id === 'C-STAFF' ? { ...c, value: null, numeric: undefined, page: null, note: '미추출' } : c));
fs.writeFileSync(anaF, JSON.stringify(ana));
const rc4 = (await POST(srv, `/api/bids/${R}/rule-checks`)).data;
check('BE-08.4 분량 기준 30쪽', rc4.find((r: any) => r.id === 'RC-LEN').standard === '30쪽 이내', rc4.find((r: any) => r.id === 'RC-LEN').standard);
const st4 = rc4.find((r: any) => r.id === 'RC-STAFF');
check('BE-08.5 미추출 기준값 → 검사 못 함', st4.verdict === '검사 못 함' && st4.actual.includes('기준값 없음'), `${st4.item}: ${st4.verdict} — ${st4.actual}`);

/* ───────── BE-07.6 페이지 하나 다시 쓰기 ───────── */
const target = pages.find((p: any) => p.kind !== '조견표' && p.body.length)!;
const before = pagesHash(M);
const rw = await POST(srv, `/api/bids/${M}/pages/${target.id}/rewrite`, { instruction: '첫 문단에 성과 지표(월별 보고)를 더 구체적으로 적는다' });
const after1 = pagesHash(M);
const changed = Object.keys(before).filter((f) => before[f] !== after1[f]);
const hist = (await get(M)).data.pages.find((p: any) => p.id === target.id).history;
check('BE-07.6 한 페이지만 다시 쓰기·직전 판 보존', rw.status === 200 && changed.length === 1 && changed[0] === `${target.id}.json` && hist.some((h: any) => JSON.stringify(h.body) === JSON.stringify(target.body)), `바뀐 파일 ${changed.join(',')} / 직전 판 v${hist[hist.length - 1]?.version} 보존`);

/* ───────── BE-12.4 두 번 고친 뒤 되돌리기 ───────── */
const p2 = pages.filter((p: any) => p.kind !== '조견표')[3];
await req(srv, 'PUT', `/api/bids/${M}/pages/${p2.id}`, { headline: `${p2.headline} (1차 수정)` });
const v1 = (await get(M)).data.pages.find((p: any) => p.id === p2.id);
await req(srv, 'PUT', `/api/bids/${M}/pages/${p2.id}`, { headline: `${p2.headline} (2차 수정)` });
const rv = await POST(srv, `/api/bids/${M}/pages/${p2.id}/revert`);
check('BE-12.4 두 번 고친 뒤 되돌리기', rv.data.headline === v1.headline, `되돌린 헤드라인 "${rv.data.headline.slice(-12)}" = 1차 수정 판`);
await POST(srv, `/api/bids/${M}/pages/${p2.id}/revert`);
await POST(srv, `/api/bids/${M}/pages/${p2.id}/revert`);

/* ───────── BE-09.4·5 약점 채택·기각과 2회차 ───────── */
d = (await get(M)).data;
const ws = d.weaknesses.filter((w: any) => w.round === 1 && w.pageIds.length);
const pick: any[] = [];
for (const w of ws) if (pick.every((p) => !p.pageIds.some((x: string) => w.pageIds.includes(x)))) pick.push(w);
const [w1, w2, w3] = pick;
if (!w3) check('BE-09.4 약점 3개 중 2개만 반영', false, `페이지가 겹치지 않는 약점이 3개 미만 (${ws.length}개)`);
else {
  await POST(srv, `/api/bids/${M}/weaknesses/${w1.id}/decision`, { decision: '채택', reason: '배점이 큰 항목이라 보완', who: '사업책임자' });
  await POST(srv, `/api/bids/${M}/weaknesses/${w2.id}/decision`, { decision: '채택', reason: '평가 기준에 명시됨', who: '사업책임자' });
  await POST(srv, `/api/bids/${M}/weaknesses/${w3.id}/decision`, { decision: '기각', reason: '수행 조건상 반영 불가', who: '사업책임자' });
  const h0 = pagesHash(M);
  const re = await POST(srv, `/api/bids/${M}/reevaluate`);
  const h1 = pagesHash(M);
  const rejUnchanged = w3.pageIds.every((pid: string) => h0[`${pid}.json`] === h1[`${pid}.json`]);
  const adoptedChanged = [...w1.pageIds, ...w2.pageIds].some((pid: string) => h0[`${pid}.json`] !== h1[`${pid}.json`]);
  check('BE-09.4 약점 3개 중 2개만 반영', re.status === 200 && rejUnchanged && adoptedChanged, `채택 ${w1.id}(${w1.pageIds}), ${w2.id}(${w2.pageIds}) → 다시 쓴 페이지 ${re.data.rewrittenPages?.join(',')}; 기각 ${w3.id}(${w3.pageIds}) 페이지 그대로 ${rejUnchanged}`);
  const rounds = JSON.parse(fs.readFileSync(path.join(bidDir(M), '5_eval', 'rounds.json'), 'utf8'));
  const r2 = rounds.find((r: any) => r.round === 2);
  check('BE-09.5 2회차 등급 변화 기록', !!r2 && r2.changes.length === d.mockEval.filter((r: any) => r.round === 1).length && r2.changes.every((c: any) => c.from && c.to), r2 ? `${r2.changes.length}개 항목: ${r2.changes.filter((c: any) => c.from !== c.to).map((c: any) => `${c.perspective}/${c.evalId} ${c.from}→${c.to}`).join(', ') || '변화 없음'}` : '2회차 없음');
}

/* ───────── BE-09.3 과거 제출본 평가 ───────── */
const pastSrc = d.sources.find((s: any) => s.kind === '과거 제안서');
const pr = (await POST(srv, `/api/bids/${M}/sources/${pastSrc.id}/review`)).data;
const wtext = pr.weaknesses.map((w: any) => w.text + ' ' + w.direction).join('\n');
const known = [
  ['신규사업 예산·KPI 부재', /신규[^\n]{0,40}(예산|KPI|성과지표)|(예산|KPI)[^\n]{0,40}신규/],
  ['신규 지표 산식 부재', /(산식|산출\s*방식|정의)[^\n]{0,40}(취업률|알선|신규\s*지표)|(취업률|알선취업률|신규\s*지표)[^\n]{0,40}(산식|산출|정의)/],
  ['독립된 위기관리 페이지 부재', /위기\s*관리|리스크/],
  ['수치·기한 오기', /오기|불일치|오류|틀린|잘못\s*적|상이/],
] as const;
const hit = known.filter(([, re]) => re.test(wtext)).map(([n]) => n);
check('BE-09.3 과거 제출본 알려진 약점 3개 이상', hit.length >= 3, `짚은 약점 ${hit.length}/4: ${hit.join(', ')} (약점 ${pr.weaknesses.length}개)`);
fs.writeFileSync(T('full.past_review.json'), JSON.stringify(pr, null, 2));

/* ───────── BE-12.1·BE-07.7 G3 변경 ───────── */
d = (await get(M)).data;
const rec = d.strategies.find((s: any) => s.recommended);
const other = d.strategies.filter((s: any) => !s.recommended);
const decF = path.join(bidDir(M), 'decisions.jsonl');
const h0 = pagesHash(M);
const g1 = await POST(srv, `/api/bids/${M}/strategy`, { strategyId: other[0].id, why: '발주기관 면담에서 경력전환 수요 확인', who: '사업책임자' });
const affected: string[] = g1.data.affectedPages;
await POST(srv, `/api/bids/${M}/pages/rewrite-affected`);
const h1 = pagesHash(M);
const untouched = Object.keys(h0).filter((f) => !affected.includes(f.replace('.json', '')));
const keptSame = untouched.every((f) => h0[f] === h1[f]);
check('BE-07.7 전략 A→B: 영향 페이지만 다시 씀', affected.length > 0 && keptSame && affected.every((pid) => h0[`${pid}.json`] !== h1[`${pid}.json`]), `${rec.name} → ${other[0].name}: 영향 ${affected.length}쪽(${affected.join(',')}) 다시 씀, 나머지 ${untouched.length}쪽 그대로 ${keptSame}`);
const lines1 = fs.readFileSync(decF, 'utf8').trim().split('\n');
await POST(srv, `/api/bids/${M}/strategy`, { strategyId: other[1]?.id ?? rec.id, why: '두 번째 검토', who: '사업책임자' });
await POST(srv, `/api/bids/${M}/strategy`, { strategyId: other[0].id, why: '최종 확정', who: '사업책임자' });
const lines3 = fs.readFileSync(decF, 'utf8').trim().split('\n');
const g3 = lines3.map((l) => JSON.parse(l)).filter((x) => x.gate === 'G3');
check('BE-12.1 G3 두 번 바꾼 뒤 세 줄', g3.length === 3 && lines3.slice(0, lines1.length).join('\n') === lines1.join('\n'), g3.map((x) => `${x.what} — ${x.why} (${x.who}, ${x.version})`).join(' | '));
// 출력 다시: 발표 원고도 새 전략으로, "추천안 기준" 표시가 사라진다
const pt0 = JSON.stringify(d.presentation);
const dl = await POST(srv, `/api/bids/${M}/deliverables`);
const d2 = (await get(M)).data;
check('INT-02 참고: 전략 변경 후 발표 원고 갱신', dl.status === 200 && JSON.stringify(d2.presentation) !== pt0 && !d2.deliverables[0].flags.includes('추천안 기준'), `표시 ${d2.deliverables[0].flags.join(',') || '없음'}`);

/* ───────── BE-12.2·3 이전 승인 ───────── */
const ok = prof.cards.find((c: any) => c.status === '확인됨' && c.type === '실적');
await POST(srv, `/api/bids/${M}/evidence-decisions`, { cardIds: [ok.id], decision: '채택', why: '실적증명원 대조 완료', who: '사업책임자' });
const { data: nb } = await POST(srv, '/api/bids', { name: '다음 입찰 (승인 이력 시험)' });
const pa1 = (await GET(srv, `/api/bids/${nb.id}/data/prior-approvals`)).data;
check('BE-12.2 다음 입찰에서 "이전 승인 있음"', pa1[ok.id] === '이전 승인 있음', `${ok.id} → ${pa1[ok.id]}`);
const oldPeriod = ok.fields['기간'];
await req(srv, 'PATCH', `/api/profile/cards/${ok.id}`, { fields: { 기간: '2021.01 ~ 2026.12' }, by: '프로필 담당자' });
const pa2 = (await GET(srv, `/api/bids/${nb.id}/data/prior-approvals`)).data;
check('BE-12.3 값이 바뀌면 "다시 확인 필요"', pa2[ok.id] === '다시 확인 필요', `${ok.id} 기간 수정 → ${pa2[ok.id]}`);
await req(srv, 'PATCH', `/api/profile/cards/${ok.id}`, { fields: { 기간: oldPeriod }, by: '프로필 담당자' });

/* ───────── BE-05.4 사용 금지 카드 (복사본에서) ───────── */
const B1 = `${M}-ban`;
copyBid(M, B1, '사용 금지 시험');
const banned = d.strengths[0].cardIds[0];
await POST(srv, `/api/profile/cards/${banned}/status`, { to: '사용 금지', by: '프로필 담당자', note: '시험: 사용 금지' });
await POST(srv, `/api/bids/${B1}/run`, { fromStage: 2, only: true });
await waitRun(srv, B1, 60 * 60 * 1000, false);
await POST(srv, `/api/bids/${B1}/run`, { fromStage: 3, only: true });
await waitRun(srv, B1, 60 * 60 * 1000, false);
const bd = (await get(B1)).data;
const appear = JSON.stringify({ fit: bd.fit, strengths: bd.strengths }).includes(`"${banned}"`);
check('BE-05.4 사용 금지 카드 제외', !appear && bd.strengths.length > 0, `${banned} 사용 금지 후 ②③ 다시 실행 → 적합도·강점에 ${appear ? '나타남' : '없음'} (강점 ${bd.strengths.length}개)`);
await POST(srv, `/api/profile/cards/${banned}/status`, { to: '미확인', by: '프로필 담당자', note: '시험 후 되돌림' });

/* ───────── BE-08.6 네트워크 없이 ───────── */
await srv.stop();
srv = (await startServer('full', PORT, { JM_AI: 'off', HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '' })) as Srv;
const off = await POST(srv, `/api/bids/${R}/rule-checks`);
check('BE-08.6 네트워크 끊고 검사', off.status === 200 && off.data.length > 5, `AI 꺼짐·외부 연결 막음 → ${off.status}, ${off.data.length}개 항목 결과`);
await srv.stop();
saveResults('full');
