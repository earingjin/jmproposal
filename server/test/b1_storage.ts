/**
 * B-1 시험 (AI 없음): BE-01 저장소, BE-02 문서 추출, BE-04 카드 저장 규칙, BE-13 개인정보 경고·접속 제한
 * 실행: npx tsx test/b1_storage.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, GET, hashTree, POST, PAST_PDF, pypdfPages, python, req, RFP_PDF, saveResults, squash, startServer, TMP, upload } from './lib';

const PORT = 18801;
let srv = await startServer('b1_storage', PORT, { JM_AI: 'off' }, { fresh: true });

/* ───── BE-01: 입찰 폴더 ───── */
const { data: bidA } = await POST(srv, '/api/bids', { name: '시험 입찰 A', client: '시험 기관', deadline: '2026-12-31' });
const dirA = path.join(srv.dataDir, 'bids', bidA.id);
const need = ['source', '1_rfp', '2_fit', '3_strategy', '4_draft', '5_eval', '6_out'];
check('BE-01.1 폴더 구조', need.every((d) => fs.existsSync(path.join(dirA, d))) && fs.existsSync(path.join(dirA, 'decisions.jsonl')), `생성: ${fs.readdirSync(dirA).join(', ')}`);

/* ───── BE-02: 추출 ───── */
const rfp = await upload(srv, bidA.id, RFP_PDF, 'RFP', '필수');
check('BE-02.1 쪽수 보고', rfp.extraction.totalPages === 27 && rfp.extraction.extractedPages > 0 && Array.isArray(rfp.extraction.failed), `전체 ${rfp.extraction.totalPages}쪽, 추출 ${rfp.extraction.extractedPages}쪽, 추출 못 한 쪽 ${JSON.stringify(rfp.extraction.failed)}`);
const past = await upload(srv, bidA.id, PAST_PDF, '과거 제안서', '선택');
check('BE-02.1b 추출 못 한 쪽 목록', past.extraction.failed.length > 0 && past.extraction.failed.every((f: any) => f.page && f.reason), `과거 제안서 ${past.extraction.totalPages}쪽 중 미추출 ${past.extraction.failed.map((f: any) => `p.${f.page}(${f.reason})`).join(', ')}`);

const { data: ex } = await GET(srv, `/api/bids/${bidA.id}/sources/${rfp.id}/extraction`);
// 평가표 쪽: 항목명·배점 대조 (원문 PDF 10쪽의 평가표 — 원문을 pypdf로 따로 읽어 대조)
const ref = pypdfPages(RFP_PDF);
const evalPage = ex.pages.find((p: any) => p.tables.some((t: any) => JSON.stringify(t).includes('신규사업제안')));
const expected: [string, string][] = [['과업수행계획', '10'], ['과업수행능력', '15'], ['성과관리역량', '10'], ['사업관리역량', '20'], ['신규사업제안', '25'], ['과업수행능력(비계량)', '80'], ['유사업무', '5점']];
const rows: string[] = evalPage ? evalPage.tables.flatMap((t: any) => t.map((r: any) => squash(r.join('|')))) : [];
const okRows = expected.filter(([n, pts]) => rows.some((r) => r.includes(squash(n)) && r.split('|').some((c) => c === pts)) && squash(ref[evalPage.page - 1]).includes(squash(n)));
check('BE-02.2 평가표 대조', !!evalPage && okRows.length === expected.length, `평가표 p.${evalPage?.page}: ${okRows.map((x) => x.join(' ')).join(', ')} (${okRows.length}/${expected.length} 일치, 원문 대조는 pypdf)`);

// 임의 조각 5개 쪽수 대조 (seed 고정 난수)
let seed = 7;
const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const textChunks = ex.chunks.filter((c: any) => c.kind === 'text' && squash(c.text).length > 30);
const picks = Array.from({ length: 5 }, () => textChunks[Math.floor(rnd() * textChunks.length)]);
// 2단 편집이라 줄 순서가 라이브러리마다 다르다 → 줄 단위로 대조하고, 적힌 쪽이 가장 많이 맞는 쪽인지 본다
const refSq = ref.map(squash);
const pageOk = picks.filter((c: any) => {
  const lines = c.text.split(/\n/).map(squash).filter((l: string) => l.length >= 10).slice(0, 6);
  const score = (i: number) => lines.filter((l: string) => refSq[i].includes(l.slice(0, 12))).length;
  const mine = score(c.page - 1);
  const best = Math.max(...refSq.map((_, i) => score(i)));
  return lines.length > 0 && mine === best && mine >= Math.ceil(lines.length * 0.6);
});
check('BE-02.3 조각 5개 쪽수', pageOk.length === 5, picks.map((c: any) => `${c.id}→p.${c.page}`).join(', ') + ` — ${pageOk.length}/5 일치`);

// 스캔 PDF
const scan = path.join(TMP, 'scan_test.pdf');
python(
  `import pdfplumber,sys
pdf=pdfplumber.open(sys.argv[1])
imgs=[pdf.pages[i].to_image(resolution=60).original.convert('RGB') for i in range(2)]
imgs[0].save(sys.argv[2], save_all=True, append_images=imgs[1:])`,
  RFP_PDF,
  scan,
);
const sc = await upload(srv, bidA.id, scan, '발주기관 공개자료', '선택', '스캔본_시험.pdf');
check('BE-02.4 스캔 PDF', sc.extraction.extractedPages === 0 && sc.extraction.failed.length === 2 && sc.extraction.failed.every((f: any) => /미추출|OCR|글자/.test(f.reason)), JSON.stringify(sc.extraction.failed));

/* ───── BE-13: 개인정보 경고 ───── */
const pii = path.join(TMP, 'pii_test.txt');
fs.writeFileSync(pii, '참여자 명단\n홍길동 900101-1234567 010-1234-5678\n');
const ps = await upload(srv, bidA.id, pii, '발주기관 공개자료', '선택', '명단_시험.txt');
check('BE-13.2 주민번호 경고', ps.warnings.some((w: string) => w.includes('주민등록번호')), ps.warnings.join(' / '));
const price = await upload(srv, bidA.id, pii, '발주기관 공개자료', '선택', '가격제안서_산출내역.txt');
check('BE-13.x 가격 원본 표시', price.priceOriginal === true, `priceOriginal=${price.priceOriginal}`);

/* ───── BE-01: 입찰 간 분리 ───── */
const { data: bidB } = await POST(srv, '/api/bids', { name: '시험 입찰 B' });
await POST(srv, `/api/bids/${bidA.id}/decisions`, { gate: 'G1', who: '시험자', what: 'A 참여', why: 'A 이유' });
await req(srv, 'PUT', `/api/bids/${bidB.id}/human-inputs`, { field: '현장 경험', content: 'B 전용 메모', author: '시험자' });
await POST(srv, `/api/bids/${bidB.id}/decisions`, { gate: 'G1', who: '시험자', what: 'B 참여', why: 'B 이유' });
const { data: A } = await GET(srv, `/api/bids/${bidA.id}`);
const { data: B } = await GET(srv, `/api/bids/${bidB.id}`);
const aStr = JSON.stringify(A.data);
const bStr = JSON.stringify(B.data);
check('BE-01.4 입찰 간 분리', !aStr.includes('B 전용 메모') && !aStr.includes('B 참여') && !bStr.includes('A 참여') && B.data.sources.length === 0 && A.data.sources.length === 5, `A: 자료 ${A.data.sources.length}건·결정 ${A.data.decisions.length}건 / B: 자료 ${B.data.sources.length}건·결정 ${B.data.decisions.length}건`);

/* ───── BE-04: 카드 저장 규칙 ───── */
const noEntity = await POST(srv, '/api/profile/cards', { type: '실적', title: '법인 없는 실적', fields: { 사업명: 'x' }, entity: '', baseDate: '2026-11', by: '시험자' });
check('BE-04.5 수행 법인 없는 실적 거부', noEntity.status === 400, `${noEntity.status} ${noEntity.data.error}`);
const aff = await POST(srv, '/api/profile/cards', { type: '실적', title: '관계사 실적 시험', fields: { 사업명: 'EAP' }, entity: '위너스제이엠', baseDate: '2026-11', usage: '적격·계량', by: '시험자' });
check('BE-04.x 관계사 카드 기본 용도', aff.data.usage === '참고' && aff.data.status === '미확인', `${aff.data.id}: 용도 ${aff.data.usage}, 상태 ${aff.data.status}`);
const noEv = await POST(srv, `/api/profile/cards/${aff.data.id}/status`, { to: '확인됨', by: '프로필 담당자' });
const st = await POST(srv, `/api/profile/cards/${aff.data.id}/status`, { to: '확인됨', by: '프로필 담당자', evidence: { kind: '계약서 사본', location: '공유드라이브/실적/시험' } });
const h = st.data.history[st.data.history.length - 1];
check('BE-04.4 상태 변경 이력', noEv.status === 400 && st.data.status === '확인됨' && h.by === '프로필 담당자' && !!h.at && h.evidence.includes('계약서 사본'), `증빙 없이 → ${noEv.status}; 이력 ${JSON.stringify(h)}`);

/* ───── BE-01: 서버를 껐다 켠다 ───── */
const before = { bids: (await GET(srv, '/api/bids')).data.length, cards: (await GET(srv, '/api/profile/cards')).data.length, decA: A.data.decisions.length };
const srcHash = hashTree(path.join(dirA, 'source'));
await srv.stop();
srv = await startServer('b1_storage', PORT, { JM_AI: 'off' });
const after = { bids: (await GET(srv, '/api/bids')).data.length, cards: (await GET(srv, '/api/profile/cards')).data.length, decA: (await GET(srv, `/api/bids/${bidA.id}`)).data.data.decisions.length };
const card = (await GET(srv, '/api/profile/cards')).data.find((c: any) => c.id === aff.data.id);
check('BE-01.5 재시작 후 보존', JSON.stringify(before) === JSON.stringify(after) && card?.status === '확인됨', `전 ${JSON.stringify(before)} → 후 ${JSON.stringify(after)}`);
check('BE-01.x 원본 읽기 전용', JSON.stringify(srcHash) === JSON.stringify(hashTree(path.join(dirA, 'source'))) && (fs.statSync(path.join(dirA, 'source', `${rfp.id}.pdf`)).mode & 0o200) === 0, '등록 원본은 읽기 전용, 재시작 전후 해시 같음');

/* ───── BE-13: 허용되지 않은 위치 ───── */
await srv.stop();
const lan = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
srv = await startServer('b1_storage', PORT, { JM_AI: 'off', JM_HOST: '0.0.0.0' });
if (lan) {
  const r = await fetch(`http://${lan}:${PORT}/api/bids`);
  const t: any = await r.json();
  const local = await fetch(`http://127.0.0.1:${PORT}/api/health`);
  check('BE-13.5 허용되지 않은 위치 차단', r.status === 403 && local.status === 200, `${lan} → ${r.status} ${t.error} / 127.0.0.1 → ${local.status}`);
} else check('BE-13.5 허용되지 않은 위치 차단', false, '사내망 주소가 없어 시험 못 함');
await srv.stop();
saveResults('b1_storage');
