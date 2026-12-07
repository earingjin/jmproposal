/**
 * 출력 시험 (AI 없음): 시각 자료 7가지 유형이 든 분량 많은 페이지로 제안서 DOCX·PPTX를 만든다.
 * 결과는 test/.tmp/docs/ 에 남는다. Word·PowerPoint로 열어 쪽수와 배치를 눈으로 확인한다.
 *   npx tsx test/b2_documents.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Bid, BidData, DraftPage, PageVisual } from '../../web/src/types';
import { proposalDocx, proposalPptx } from '../src/output/documents';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp', 'docs');
fs.mkdirSync(OUT, { recursive: true });

const para = (pid: string, i: number, text: string) => ({ id: `${pid}-${i}`, text, cardIds: [], checkIds: [] });
const long = [
  '관광일자리센터의 취업자 수는 2024년 260명, 2025년 280명으로 늘었습니다. 2026년에는 공사 목표인 취업자 수 301명을 달성하고, 신규 지표인 취업률 15%와 알선취업률 10%를 함께 관리하겠습니다. 성과는 월별로 집계해 공사에 보고합니다.',
  '관광기업의 채용수요를 상반기에 먼저 확보하겠습니다. 2월 수요조사에서 참여 기업을 모으고, 기업별 채용 직무·인원·시기를 카드로 정리해 구직자 준비 프로그램과 연결합니다. 확보한 수요는 매칭데이 5회와 1:1 알선으로 연결합니다.',
  '상주인력 4명이 1:1 취업컨설팅을 맡습니다. 진단(버크만·직무적성) → 이력서·면접 코칭 → 알선 → 사후관리의 4단계로 운영하고, 단계마다 상담 기록을 남겨 다음 상담자가 이어받을 수 있게 합니다.',
  '관광 현직자 멘토 20명을 모집해 호텔·여행·MICE·외식 직무별 멘토링을 연 8회 운영하겠습니다. 수도권 외 지역 구직자를 위해 부산·강원·제주에서 찾아가는 멘토링을 각 1회 이상 엽니다.',
  '취업취약계층 취업자 수 100명은 일경험사업 연계와 지방 확대 프로그램으로 확보하겠습니다. 대상자별 맞춤 일정과 교통비 지원을 함께 안내해 참여 중도 이탈을 줄입니다.',
  '모든 성과 지표는 산식과 증빙 자료를 미리 정해 두고, 분기마다 공사와 함께 점검해 목표 미달 항목은 다음 분기 실행 계획에 반영하겠습니다.',
];
const visuals: PageVisual[] = [
  { layout: '추진 체계도', title: '관광일자리센터 추진 체계', items: [
    { label: '한국관광공사', detail: '사업 총괄·성과 점검, 분기 보고 수령' },
    { label: '센터 운영팀', detail: '상주 4명 — 상담·알선·프로그램 운영' },
    { label: '관광기업 협력망', detail: '채용수요 제공, 매칭데이 참여' },
    { label: '현직자 멘토단', detail: '직무별 멘토링 연 8회' },
    { label: '지역 거점', detail: '부산·강원·제주 찾아가는 상담' },
  ], table: null },
  { layout: '로드맵', title: '2026 연간 추진 일정', items: [
    { label: '1~2월', detail: '착수 보고, 채용수요 조사, 멘토 모집' },
    { label: '3~4월', detail: '상반기 매칭데이 2회, 1:1 컨설팅 본격 운영' },
    { label: '5~6월', detail: '지방 찾아가는 상담, 중간 성과 점검' },
    { label: '7~9월', detail: '하반기 수요 재조사, 매칭데이 2회' },
    { label: '10~11월', detail: '취약계층 집중 알선, 매칭데이 1회' },
    { label: '12월', detail: '성과 집계, 결과 보고서 제출' },
  ], table: null },
  { layout: '지표표', title: '성과 지표와 목표', items: [], table: { head: ['지표', '산식·정의', '목표', '측정 방법'], rows: [
    ['취업자 수', '센터 지원 후 취업 확인 인원', '301명', '4대보험 가입 확인'],
    ['취업률', '취업자 수 ÷ 상담 등록자 수', '15%', '월별 집계'],
    ['알선취업률', '알선 취업자 ÷ 알선 건수', '10%', '알선 대장 대조'],
    ['취약계층 취업자', '취약계층 중 취업자', '100명', '대상 증빙 확인'],
    ['만족도', '프로그램 참여자 만족도', '4.5/5.0', '종료 설문'],
  ] } },
  { layout: '조직도', title: '운영 조직', items: [
    { label: '센터장 (PM)', detail: '총괄 책임, 공사 보고' },
    { label: '컨설팅팀', detail: '1:1 상담·진단 2명' },
    { label: '기업협력팀', detail: '채용수요 발굴·알선 1명' },
    { label: '프로그램팀', detail: '멘토링·특강 운영 1명' },
  ], table: null },
  { layout: '절차', title: '1:1 취업컨설팅 절차', items: [
    { label: '접수·진단', detail: '버크만·직무적성 검사로 강점 파악' },
    { label: '목표 설정', detail: '희망 직무와 준비 과제 합의' },
    { label: '역량 강화', detail: '이력서·면접 코칭, 직무 특강' },
    { label: '알선', detail: '확보한 채용수요에 맞춰 추천' },
    { label: '사후관리', detail: '취업 후 3개월 적응 상담' },
  ], table: null },
  { layout: '비교표', title: '기존 운영 대비 개선', items: [], table: { head: ['구분', '기존', '개선'], rows: [
    ['채용수요', '구직자 모집 후 기업 탐색', '상반기 수요 선확보'],
    ['컨설팅', '일반 상담 중심', '진단 기반 맞춤 컨설팅'],
    ['지역', '수도권 중심', '3개 지역 찾아가는 상담'],
    ['성과관리', '연말 집계', '월별 집계·분기 점검'],
  ] } },
  { layout: '핵심 요약', title: '제안의 핵심', items: [
    { label: '수요 선확보', detail: '상반기에 채용수요를 먼저 모아 미스매칭을 줄입니다' },
    { label: '진단 기반 컨설팅', detail: '검사 결과로 직무를 좁혀 알선 성공률을 높입니다' },
    { label: '관광 현직자', detail: '직무별 현직자 멘토링으로 관광 특화 서비스를 제공합니다' },
    { label: '지표 관리', detail: '신규 지표를 월별로 관리해 목표를 지킵니다' },
  ], table: null },
];

const bid = { id: 'bid-test', name: '2026 관광일자리센터 및 취업지원서비스 운영 대행', agency: '한국관광공사' } as unknown as Bid;
const pages: DraftPage[] = [
  { id: 'P01', kind: '조견표', headline: '평가항목 조견표', reqIds: [], cardIds: [], evalId: null, themeIds: [], body: [], status: '작성됨', version: 1, updatedAt: '', history: [] },
  ...visuals.map((v, i) => {
    const id = `P${String(i + 2).padStart(2, '0')}`;
    return { id, kind: '본문' as const, headline: `${v.layout}: 채용수요를 먼저 확보해 관광 구인·구직 미스매칭을 줄이겠습니다`, reqIds: ['R-01'], cardIds: [], evalId: i < 4 ? 'E-N1' : 'E-N2', themeIds: [], body: long.map((t, k) => para(id, k, t)), visual: v, status: '작성됨' as const, version: 1, updatedAt: '', history: [] };
  }),
];
const d = {
  rfp: { evalItems: [
    { id: 'E-N1', name: '과업수행계획', points: 10, kind: '비계량', criteria: ['추진 전략', '일정'] },
    { id: 'E-N2', name: '과업수행능력', points: 15, kind: '비계량', criteria: ['전문성', '교육역량'] },
  ] },
  outline: [{ evalId: 'E-N1', pages: 4, pageIds: ['P02', 'P03', 'P04', 'P05'] }, { evalId: 'E-N2', pages: 3, pageIds: ['P06', 'P07', 'P08'] }],
} as unknown as BidData;

const banner = '후보본 — 미결 판단 없음, 미해결 확인 0건';
fs.writeFileSync(path.join(OUT, '제안서.docx'), await proposalDocx(bid, d, pages, [], banner));
fs.writeFileSync(path.join(OUT, '제안서.pptx'), await proposalPptx(bid, d, pages, [], banner));
console.log(`페이지 ${pages.length}쪽 → ${OUT}`);

// 실제 입찰로도 만든다: npx tsx test/b2_documents.ts <입찰 ID>  (데이터는 읽기만 한다)
const realId = process.argv[2];
if (realId) {
  const { getBid, getBidData } = await import('../src/store/bids');
  const { getCards } = await import('../src/store/profile');
  const rb = getBid(realId);
  const rd = getBidData(realId);
  const cards = getCards();
  fs.writeFileSync(path.join(OUT, '실제_제안서.docx'), await proposalDocx(rb, rd, rd.pages!, cards, banner));
  fs.writeFileSync(path.join(OUT, '실제_제안서.pptx'), await proposalPptx(rb, rd, rd.pages!, cards, banner));
  console.log(`실제 입찰 ${realId}: 페이지 ${rd.pages!.length}쪽 → ${OUT}`);
}
