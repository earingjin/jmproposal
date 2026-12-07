import type {
  BidData,
  CheckItem,
  Commitment,
  Deliverable,
  DraftPage,
  MockEvalResult,
  Note,
  Paragraph,
  Presentation,
  RfpAnalysis,
  Strategy,
  Strength,
  Weakness,
  WinTheme,
  FitSummary,
  OutlineItem,
  SourceFile,
} from '../../types';

/**
 * 예시 데이터 — 첫 적용 사례: 한국관광공사 「2026 관광일자리센터 및 취업지원서비스 운영 대행」
 * 원문 쪽수는 「2. 제안요청서(2026 관광일자리센터 및 취업지원서비스 운영 대행).pdf」의 PDF 쪽 번호.
 * 2026년 기준 수치이며 현재 값은 확인하지 않았다(PRD 14절).
 */

const T0 = '2026-12-03T18:20:00+09:00';

/* ───────── 원본 자료 ───────── */
const sources: SourceFile[] = [
  {
    id: 'SRC-01',
    fileName: '2. 제안요청서(2026 관광일자리센터 및 취업지원서비스 운영 대행).pdf',
    category: '필수',
    kind: 'RFP',
    format: 'PDF',
    size: 1156783,
    registeredAt: '2026-12-03T17:58:00+09:00',
  },
  {
    id: 'SRC-02',
    fileName: '[제안서] 2026 관광일자리센터 및 취업지원서비스 운영 대행_제이엠커리어_2025.12.22.pdf',
    category: '선택',
    kind: '과거 제안서',
    format: 'PDF',
    size: 4342764,
    registeredAt: '2026-12-03T18:01:00+09:00',
  },
];

/* ───────── ① RFP 분석 ───────── */
const rfp: RfpAnalysis = {
  overview: [
    { label: '사업명', value: '2026 관광일자리센터 및 취업지원서비스 운영 대행', page: 3 },
    { label: '발주기관', value: '한국관광공사 (관광인재양성팀)', page: 16 },
    { label: '용역기간', value: '계약체결일로부터 2027.01.31.까지', page: 3 },
    { label: '계약금액', value: '479,870,000원 (부가세 포함)', page: 3 },
    { label: '계약방법', value: '제한경쟁입찰, 협상에 의한 계약, 사후원가검토조건부 계약', page: 3 },
    { label: '과업수행장소', value: '한국관광공사 서울센터, 원주 본사 등 전국', page: 7 },
    { label: '사업 목적', value: '관광일자리센터 중심 온·오프라인 취업지원서비스 제공과 관광전문인력포털 운영', page: 3 },
  ],
  problems: [
    { text: '성과·일자리 질 지표 부족 — 취업자 수 외에 일자리의 질을 확인할 신규 정량지표(취업률·알선취업률) 필요', page: 6 },
    { text: '구인·구직 미스매칭 심화 — 수요 회복에도 열악한 근로조건으로 취업 기피, 산업-교육 간 직무정보 부족', page: 6 },
    { text: '관광일자리센터 차별성 확보 — 일반 일자리센터의 범용 서비스를 넘어선 관광산업 특화 전문서비스 필요', page: 6 },
  ],
  requirements: [
    { id: 'R-01', type: '필수', page: 3, text: '상근 인원 총 5명 이상(관광일자리센터 근무, 투입율 100%)', quote: '(상근) 인원 총 5명 이상(관광일자리센터 근무, 투입율 100%)' },
    { id: 'R-02', type: '필수', page: 3, text: '비상주 컨설턴트 1,500시간 운영(총 4,500건 컨설팅일지 증빙)', quote: '(비상주) 컨설턴트 1,500시간(시간×3건, 총 4,500건 컨설팅일지 증빙제출)' },
    { id: 'R-03', type: '필수', page: 3, text: 'PM(센터장): 일자리센터 또는 직업훈련기관 경력 2년 이상', quote: 'PM (센터장) • (필수) 일자리센터 또는 직업훈련기관 경력 2년 이상' },
    { id: 'R-04', type: '우대', page: 3, text: 'PM: 일자리센터·관광분야·직업훈련기관 근무 경력 10년 이상', quote: '• (우대) 일자리센터‧관광분야‧직업훈련기관 근무 경력 10년 이상' },
    { id: 'R-05', type: '필수', page: 3, text: '컨설턴트: 관광분야 직종 2년 이상 근무경력', quote: '컨설턴트 • (필수) 관광분야 직종에서 2년 이상 근무경력' },
    { id: 'R-06', type: '필수', page: 3, text: '관광일자리 환경분석 및 사업 추진계획 수립', quote: 'ㅇ 관광일자리 환경분석 및 추진계획 수립 - 사업운영 및 성과목표 설정, 운영 로드맵, 세부추진계획 및 홍보 계획 수립' },
    { id: 'R-07', type: '필수', page: 4, text: '온·오프라인 1:1 취업컨설팅 상시 운영(구직·진로·역량강화·일반상담)', quote: '□ 온ᆞ오프라인 취업컨설팅 운영 ㅇ (기 간) 상시운영 … 1:1 컨설팅으로 ①구직(이력서 클리닉, 모의면접)/②진로 탐색(적성검사)/③역량강화(커리어설계)/④일반상담' },
    { id: 'R-08', type: '목표', page: 4, text: '취업 매칭행사 5회 개최', quote: '□ 취업 매칭행사 개최 … ㅇ (개최시기 및 횟수) 5회' },
    { id: 'R-09', type: '목표', page: 4, text: '온·오프라인 취업·직무 특강 연 10회 이상(오프라인 최소 5회)', quote: 'ㅇ (운영횟수 방법) 연 10회 이상 / 오프라인 최소 5회 이상' },
    { id: 'R-10', type: '목표', page: 4, text: '찾아가는 현직자 취업멘토링 연 8회 이상(지방 최소 3회)', quote: 'ㅇ (운영횟수) 연 8회 이상(전국 대상) / 지방 최소 3회 이상' },
    { id: 'R-11', type: '목표', page: 4, text: '공사 취업지원서비스 지방 확대 최소 5회', quote: '□ 공사 취업지원서비스 지방 확대 ㅇ (운영횟수) 최소 5회' },
    { id: 'R-12', type: '목표', page: 4, text: '고용노동부 일경험사업 관광분야 연계(모집규모 100명)', quote: '□ 고용노동부 등 일경험사업 관광분야 연계 … ㅇ (모집규모) 100명 목표' },
    { id: 'R-13', type: '필수', page: 5, text: '직무적성검사(브레인코드 등) 서비스 제공(건당 15,000원 이내, 300~400건)', quote: '※ 건당 15,000원 이내, 수량 3~400건 이내로 시행' },
    { id: 'R-14', type: '필수', page: 6, text: '관광기업 일자리 수요조사(2026.2~3월, 유효표본 200명 내외)', quote: 'ㅇ 추진기간 : 2026. 2~3월(2월 조사, 3월 결과분석) … ㅇ 유효표본 : 200명 내외' },
    { id: 'R-15', type: '필수', page: 6, text: '신규사업 제안: 공사 특화프로그램 2건 + 관광인서포터즈 변경 1건, 예산 15,000천원 이내', quote: 'ㅇ 예산 활용 규모 : 15,000천원 이내 … 관광인서포터즈(기존) 공사 특화프로그램으로 변경 1건 / 신규사업 공사 특화프로그램 제안 2건' },
    { id: 'R-16', type: '필수', page: 10, text: '신규지표(취업률·알선취업률), 취업취약계층 취업자 수, 고용의 질 성과 제고 방안', quote: '◦ 신규지표 (취업률, 알선취업율), 취업취약계층 취업자 수, 고용의 질(정규직 비중) 등 의 성과 제고 방안' },
    { id: 'R-17', type: '필수', page: 10, text: '개인정보보호 및 저작권법 관리방안 제시', quote: '◦ 개인정보보호 및 저작권법 관리방안 제시' },
    { id: 'R-18', type: '필수', page: 10, text: '과업 운영 전반에 대한 위기관리 방안 제시', quote: '과업 운영 전반에 대한 위기관리 방안 제시' },
    { id: 'R-19', type: '필수', page: 10, text: '비상주 컨설턴트 운영 방안의 적정성', quote: '◦ 비상주 컨설턴트 운영 방안의 적정성' },
    { id: 'R-20', type: '필수', page: 10, text: '관광인 유입률·이용률 제고, 구직자·구인기업 확보 및 관리 방안', quote: '◦ 관광인 유입률 및 이용률 제고 방안, 구직자·구인기업 확보 및 관리 방안 등 일자리센터 핵심고객 확보 및 관리 방안' },
    { id: 'R-21', type: '필수', page: 7, text: '격주보고 및 단계별 보고(착수보고: 계약일로부터 1주일 이내)', quote: '- 격주보고 : 격주계획/실적 … - 착수보고 : 계약일로부터 1주일 이내, 과업 실행계획서 포함' },
    { id: 'R-22', type: '필수', page: 7, text: '결과보고서(인쇄 10부·전자파일)와 사후원가정산 검토보고서 제출', quote: 'ㅇ 결과보고서(인쇄자료 10부 및 전자파일) … ㅇ 사후원가정산 검토보고서' },
    { id: 'R-23', type: '필수', page: 12, text: '투입인력 성명은 특수부호로 표기(예: 김**)', quote: 'ㅇ 투입인력 성명 등은 특수부호를 사용하여 기재한다. 예) 김**' },
    { id: 'R-24', type: '필수', page: 12, text: 'PM 재직증명서 제출, PM(센터장)이 직접 발표', quote: 'ㅇ 제안서에 사업관리자(PM)를 명확하게 기재하고 … 사업관리자(PM)의 재직증명서를 제출하여야한다.' },
    { id: 'R-25', type: '필수', page: 7, text: '정액 부분 구성비 61% 초과 불가', quote: '* 단, 정액 부분은 구성비 61% 초과 불가' },
    { id: 'R-26', type: '우대', page: 6, text: '교육프로그램 내재화(상주인력 교육역량 확보)', quote: '· (교육프로그램 내재화) 관광일자리센터 상주인력 교육역량 확보' },
  ],
  evalItems: [
    { id: 'E-T', name: '기술능력평가', points: 90, kind: '기술', parentId: null, page: 10, criteria: ['계량 10 + 비계량 80'] },
    { id: 'E-Q', name: '제안사 평가(계량)', points: 10, kind: '계량', parentId: 'E-T', page: 10, criteria: [] },
    { id: 'E-Q1', name: '회사경영상태(신용평가등급)', points: 5, kind: '계량', parentId: 'E-Q', page: 10, criteria: ['입찰공고일 이전 평가된 유효 신용평가등급'] },
    { id: 'E-Q2', name: '유사업무 수행경험', points: 5, kind: '계량', parentId: 'E-Q', page: 10, criteria: ['공고일 기준 최근 3년간 유사용역실적'] },
    { id: 'E-N', name: '과업수행능력(비계량)', points: 80, kind: '비계량', parentId: 'E-T', page: 10, criteria: [] },
    { id: 'E-N1', name: '과업수행계획', points: 10, kind: '비계량', parentId: 'E-N', page: 10, criteria: ['과업목적 및 사업내용의 이해도', '과업수행 계획의 구체성 및 타당성', '사업추진전략과 실행계획의 구체성 및 실현가능성'] },
    { id: 'E-N2', name: '과업수행능력', points: 15, kind: '비계량', parentId: 'E-N', page: 10, criteria: ['관광일자리센터·관광전문인력포털 운영 전문성', '관광분야 취업프로그램 교육역량 내재화', '개인정보보호 및 저작권법 관리방안', '온오프라인 홍보·마케팅 역량'] },
    { id: 'E-N3', name: '성과관리역량', points: 10, kind: '비계량', parentId: 'E-N', page: 10, criteria: ['신규지표·취업취약계층·고용의 질 성과 제고 방안', '과업 운영 전반에 대한 위기관리 방안'] },
    { id: 'E-N4', name: '사업관리역량', points: 20, kind: '비계량', parentId: 'E-N', page: 10, criteria: ['비상주 컨설턴트 운영 방안의 적정성', '예산·일정·계획의 합리적 제시', '핵심고객(구직자·구인기업) 확보 및 관리 방안'] },
    { id: 'E-N5', name: '신규사업제안', points: 25, kind: '비계량', parentId: 'E-N', page: 10, criteria: ['제안된 신규사업의 실현가능성 및 타당성', '타 일자리센터와의 차별성'] },
    { id: 'E-P', name: '입찰가격평가(계량)', points: 10, kind: '가격', parentId: null, page: 10, criteria: ['총 제안비용'] },
  ],
  conditions: [
    { id: 'C-LEN', group: '제출 조건', item: '본문 분량', value: '40페이지 이내 (표지·목차·간지·최종면 제외)', numeric: 40, unit: '쪽', page: 12, quote: 'ㅇ 작성분량은 과업수행제안서의 경우, 전체본은 40페이지 이내(표지, 목차, 간지, 최종면 등을 제외한 본문)로 하고, PPT 형식으로 작성한다.' },
    { id: 'C-LEN-PENALTY', group: '제출 조건', item: '분량 초과 시', value: '감점 -0.5점', numeric: -0.5, page: 10, quote: '◦ 제안서의 분량이 40페이지를 초과하였을 경우 … 감점 -0.5' },
    { id: 'C-FORMAT', group: '제출 조건', item: '작성·제출 형식', value: 'PPT 형식, A4, PDF 파일로 제출', page: 12, quote: '* 제출형식 : pdf 파일로 제출' },
    { id: 'C-MASK', group: '제출 조건', item: '성명 표기', value: '투입인력 성명은 특수부호로 표기 (예: 김**)', page: 12, quote: 'ㅇ 투입인력 성명 등은 특수부호를 사용하여 기재한다. 예) 김**' },
    { id: 'C-BANNED', group: '기준값', item: '금지 표현', value: '“~할 수도 있다”, “~이 가능하다”, “~을 고려하고 있다”, “~에 동의한다”', page: 12, quote: '“∼할 수도 있다”, “∼이 가능하다”, “∼을 고려하고 있다”, “∼에 동의한다” 등처럼 모호한 표현은 제안서 평가 시 불가능한 것으로 간주한다.' },
    { id: 'C-STAFF', group: '기준값', item: '상근 인원', value: '5명 이상', numeric: 5, unit: '명', page: 3, quote: '(상근) 인원 총 5명 이상(관광일자리센터 근무, 투입율 100%)' },
    { id: 'C-HOURS', group: '기준값', item: '비상주 컨설턴트 시간', value: '1,500시간', numeric: 1500, unit: '시간', page: 3, quote: '(비상주) 컨설턴트 1,500시간' },
    { id: 'C-NEWBUDGET', group: '기준값', item: '신규사업 예산', value: '15,000천원 이내', numeric: 15000, unit: '천원', page: 6, quote: 'ㅇ 예산 활용 규모 : 15,000천원 이내' },
    { id: 'C-FIXED', group: '기준값', item: '정액 부분 구성비', value: '61% 이하', numeric: 61, unit: '%', page: 7, quote: '* 단, 정액 부분은 구성비 61% 초과 불가' },
    { id: 'C-PT', group: '제출 조건', item: '발표', value: '제안서 및 프리젠테이션 평가, PM(센터장)이 직접 발표', page: 9, quote: 'ㅇ 실무를 총괄할 PM(센터장)이 직접 프리젠테이션 실시' },
    { id: 'C-PT-TIME', group: '기준값', item: '발표 시간 제한', value: null, page: null, note: 'RFP 본문에서 찾지 못함 — 입찰공고문 또는 평가 안내 확인' },
    { id: 'C-DEADLINE', group: '일정', item: '제안서 제출 마감일', value: null, page: null, note: '입찰공고문 미등록 — 공고문 등록 시 추출' },
    { id: 'C-SURVEY', group: '일정', item: '관광기업 수요조사', value: '2026.2~3월 (2월 조사, 3월 결과분석)', page: 6 },
    { id: 'C-KICKOFF', group: '일정', item: '착수보고', value: '계약일로부터 1주일 이내', page: 7 },
    { id: 'C-ELIG-1', group: '참가자격', item: '나라장터 입찰참가 등록', value: '입찰일 전일까지 G2B 입찰참가 등록', page: 8 },
    { id: 'C-ELIG-2', group: '참가자격', item: '유사 실적', value: '최근 3년간 단일 계약 1억원 이상(부가세 포함) 오프라인 고용지원 서비스 용역 실적', page: 8, quote: '최근 3년간(공고일 기준) 정부, 지자체, 공공기관, 민간기업에서 단일 계약 건으로 ‘오프라인 고용지원 서비스 제공 및 운영 관련 용역수행’으로 계약금액이 1억원 이상(부가세 포함)의 실적이 있는 자' },
    { id: 'C-ELIG-3', group: '참가자격', item: '공동수급·하도급', value: '공동수급 불허, 하도급 불허', page: 8 },
    { id: 'C-ELIG-4', group: '참가자격', item: '부정당업자 제재', value: '입찰참가자격 제한에 해당하지 않을 것', page: 8 },
  ],
  intents: [
    { question: '왜 이 사업에 예산을 쓰는가', interpretation: '관광산업 수요는 회복됐지만 인력 확보가 어려워, 공사가 직접 관광 특화 고용서비스를 유지해 산업 인력난을 완화하려 한다.', pages: [2, 6] },
    { question: '어떤 문제를 풀려 하는가', interpretation: '공사가 명시한 세 문제(성과·일자리 질 지표, 구인·구직 미스매칭, 센터 차별성)를 동시에 풀 운영 모델을 찾고 있다.', pages: [6] },
    { question: '왜 이 평가항목과 배점인가', interpretation: '비계량 80점 중 신규사업(25)과 사업관리(20)가 45점이다. 기존 운영 대행의 반복보다 새 특화 모델과 실행 관리 능력을 가장 크게 보려 한다.', pages: [10] },
    { question: '무엇이 새로 들어왔는가', interpretation: '취업률·알선취업률 신규 지표, 컨설턴트 비상근직 전환, 교육프로그램 내재화가 새로 들어왔다. 성과 산식과 내부 교육 역량을 증명해야 한다.', pages: [2, 6] },
  ],
  changes: [
    { item: '신규 정량지표 도입', detail: '취업률(15%), 알선취업률(10%) 신규 도입', page: 2 },
    { item: '관리지표 삭제', detail: '취업멘토링 만족도 지표 삭제', page: 2 },
    { item: '컨설턴트 비상근직 전환', detail: '관광업계 종사 경력자의 관광직무 기반 전문컨설팅', page: 6 },
    { item: '교육프로그램 내재화', detail: '관광일자리센터 상주인력 교육역량 확보', page: 6 },
    { item: '관광인서포터즈 변경', detail: '기존 관광인서포터즈를 공사 특화프로그램으로 변경 제안', page: 6 },
    { item: '잔여 예산의 신규사업 활용', detail: '작년 대비 축소된 과업으로 발생한 잔여 예산 활용', page: 6 },
  ],
  mismatches: [
    {
      id: 'MM-01',
      item: '2024년 취업자 수',
      values: [
        { value: '258명', source: 'RFP', page: 2 },
        { value: '260명', source: '과거 제안서(2026 운영제안서)', page: 14 },
      ],
      pattern: '2024년[^.]{0,20}260명',
      reference: '258명',
    },
  ],
};

/* ───────── ② 적합도 ───────── */
const fit: FitSummary = {
  eligibility: [
    { item: '나라장터 입찰참가 등록', verdict: '확인 필요', cardIds: [], page: 8, note: '등록 여부를 확인할 근거 카드가 없음' },
    { item: '최근 3년 단일 계약 1억원 이상 오프라인 고용지원 실적', verdict: '충족', cardIds: ['C-R02'], page: 8, note: '국민취업지원제도 위탁 실적(실적증명원 확인됨)' },
    { item: '관광일자리센터 운영 실적(유사업무 계량 평가용)', verdict: '확인 필요', cardIds: ['C-R01'], page: 10, note: '과거 제안서의 주장만 있고 증빙 미확인' },
    { item: '공동수급·하도급 불허', verdict: '충족', cardIds: [], page: 8, note: '단독 참여 기준' },
    { item: '부정당업자 제재 미해당', verdict: '확인 필요', cardIds: [], page: 8, note: '조달청 조회 필요' },
  ],
  directAreas: [
    { area: '공공 고용서비스 위탁', reason: '취업상담·알선·사후관리 등 RFP 과업의 핵심이 기존 위탁 사업과 같다', cardIds: ['C-A01', 'C-R02'] },
    { area: '산업 특화 센터 운영', reason: '관광일자리센터 운영 경험(과거 제안서 주장)이 직접 해당한다', cardIds: ['C-R01'] },
  ],
  adjacentAreas: [
    { area: '전직지원', use: '타 산업 경력자의 관광 분야 경력전환 지원에 전직지원 방법론을 옮겨 온다', cardIds: ['C-R03'] },
    { area: '진단·데이터', use: '버크만 진단과 데이터 기반 성과관리로 신규 지표 관리를 뒷받침한다', cardIds: ['C-P01', 'C-P02'] },
  ],
  gaps: [
    { text: '관광기업 채용수요 확보 근거', reqIds: ['R-14', 'R-15', 'R-20'] },
    { text: '신규 지표 산식·분모 관리 방안', reqIds: ['R-16'] },
  ],
  risks: [
    { text: '관광일자리센터 운영 실적의 증빙이 없음 — 과거 제안서의 주장만 존재', level: '높음' },
    { text: '2024년 취업자 수가 문서마다 다름(258명 vs 260명) — 오기 감점 위험', level: '중간' },
    { text: '관계사(위너스제이엠·제이엠코아·미래솔) 실적이 직접 실적으로 섞일 위험', level: '중간' },
    { text: '컨설턴트 비상근 전환으로 관광분야 2년 경력자 확보가 어려울 수 있음', level: '중간' },
  ],
  evalVerdicts: [
    { evalId: 'E-N1', verdict: '고득점 가능', reason: '발주 의도와 문제 3가지가 명확해 이해도·추진전략을 구체적으로 쓸 수 있다' },
    { evalId: 'E-N2', verdict: '확인 필요', reason: '관광 운영 전문성의 근거(C-R01)가 미확인이다' },
    { evalId: 'E-N3', verdict: '감점 위험', reason: '과거 제안서에서 신규 지표 산식과 위기관리 페이지가 빠졌다' },
    { evalId: 'E-N4', verdict: '고득점 가능', reason: '인력·예산 기준이 명확하고 위탁 운영 경험(확인됨)이 있다' },
    { evalId: 'E-N5', verdict: '집중 보완', reason: '배점이 가장 크지만 관광기업 채용수요 확보 근거가 공백이다' },
    { evalId: 'E-Q1', verdict: '확인 필요', reason: '유효 신용평가등급 확인서가 등록되지 않았다' },
    { evalId: 'E-Q2', verdict: '확인 필요', reason: '최근 3년 유사용역 실적 건수를 확인해야 한다' },
  ],
};

/* ───────── ③ 특장점 ───────── */
const strengths: Strength[] = [
  { id: 'S-01', evalId: 'E-N1', text: '공공 고용서비스 위탁 운영 경험으로 실행계획을 월 단위로 제시', cardIds: ['C-R02'], reasons: { relevance: '상 — 운영 대행 과업과 같은 구조', evidence: '상 — 실적증명원', inimitability: '중', recency: '상 — 2025년까지 수행' } },
  { id: 'S-02', evalId: 'E-N1', text: '지난 제안의 심사 약점을 반영한 계획 구성', cardIds: ['C-K01'], reasons: { relevance: '상', evidence: '중 — 내부 회의록', inimitability: '상 — 회사 고유 경험', recency: '상' } },
  { id: 'S-03', evalId: 'E-N2', text: '관광분야 현직 전문 컨설턴트 풀', cardIds: ['C-H01'], reasons: { relevance: '상 — 비상근 컨설턴트 요건과 일치', evidence: '하 — 계약 형태 미확인', inimitability: '중', recency: '하 — 기준일 2025.11' } },
  { id: 'S-04', evalId: 'E-N2', text: '진단 기반 컨설팅(버크만)', cardIds: ['C-P01'], reasons: { relevance: '중 — 직무적성검사 과업과 연결', evidence: '하 — 운영 실적 미확인', inimitability: '상', recency: '중' } },
  { id: 'S-05', evalId: 'E-N2', text: '고용서비스 우수기관 인증', cardIds: ['C-I02'], reasons: { relevance: '중', evidence: '상 — 인증서', inimitability: '중', recency: '상 — 2027.06까지 유효' } },
  { id: 'S-06', evalId: 'E-N3', text: '데이터 기반 성과관리(RPA 맞춤 채용정보)', cardIds: ['C-P02'], reasons: { relevance: '중 — 알선취업률 관리', evidence: '하', inimitability: '중', recency: '중' } },
  { id: 'S-07', evalId: 'E-N3', text: '위탁 사업의 취업률 산식 관리 경험', cardIds: ['C-R02'], reasons: { relevance: '상 — 신규 지표 산식', evidence: '상', inimitability: '중', recency: '상' } },
  { id: 'S-08', evalId: 'E-N4', text: '전국 지사망을 활용한 지방 확대 운영', cardIds: ['C-I01'], reasons: { relevance: '상 — 지방 확대 5회, 멘토링 지방 3회', evidence: '하 — 기준일 2025.11 미확인', inimitability: '상', recency: '하' } },
  { id: 'S-09', evalId: 'E-N4', text: '대규모 컨설턴트 인력 기반 대체 인력 운영', cardIds: ['C-H03'], reasons: { relevance: '중', evidence: '하', inimitability: '중', recency: '하' } },
  { id: 'S-10', evalId: 'E-N4', text: '구인기업 확보를 위한 서치펌 연계', cardIds: ['C-N02'], reasons: { relevance: '중', evidence: '하', inimitability: '중', recency: '하' } },
  { id: 'S-11', evalId: 'E-N5', text: '관광기업 채용 협력으로 채용수요 선확보', cardIds: ['C-N01'], reasons: { relevance: '상 — 미스매칭 문제에 직접 대응', evidence: '하 — 확약서 없음', inimitability: '상', recency: '상' } },
  { id: 'S-12', evalId: 'E-N5', text: '전직지원 방법론을 관광 분야 경력전환에 적용', cardIds: ['C-R03'], reasons: { relevance: '중 — 인접 영역 전환', evidence: '상 — 계약서 사본', inimitability: '상', recency: '상' } },
];

/* ───────── ④ 전략·핵심 메시지 ───────── */
const strategies: Strategy[] = [
  {
    id: 'ST-1',
    name: '관광기업 채용수요 선확보형',
    message: '관광기업의 채용수요를 먼저 확보하고, 구직자를 "채용이 예정된 자리"로 연결한다',
    targetEvalIds: ['E-N5', 'E-N4', 'E-N3'],
    neededEvidence: [
      { text: '관광기업 채용 협력 확약(10개사 이상)', cardId: 'C-N01', secured: false },
      { text: '위탁 사업 매칭·알선 실적', cardId: 'C-R02', secured: true },
      { text: '지난 제안의 약점 회고', cardId: 'C-K01', secured: true },
    ],
    objections: ['수요조사는 RFP 기본 과업이므로 신규성이 약하다는 지적', '기업 확약 없이 "선확보"를 약속할 수 있는가'],
    conditions: { people: '상근 5명 중 기업발굴 전담 1명 지정', budget: '신규사업 15,000천원 중 매칭데이 8,000천원', partners: '관광기업지원센터 8곳·광역지자체 4곳 기존 협력망 활용' },
    failure: '상반기 기업 확보가 목표의 50% 미만이면 알선취업률 10% 미달 위험 → 7월 중간점검에서 경력전환 트랙으로 예산 전환',
    verification: {
      q1: '기존 방식(구직자 중심 운영)이 풀지 못한 수요 정보 부족을 직접 겨냥한다',
      q2: '실행계획은 있으나 기업 확약 근거가 아직 없다',
      q3: '기존 인력 내 전담 1명, 신규사업 예산 범위 안에서 가능하다',
    },
    recommended: true,
    recommendReason: '배점이 큰 신규사업(25)과 사업관리(20)에 직접 대응하고, 신규 지표 알선취업률 10%와 산식이 바로 연결된다. 근거 공백(기업 확약)은 G2와 확인 필요로 관리할 수 있다.',
    adjacentNotes: [],
  },
  {
    id: 'ST-2',
    name: '산업 내 경력전환 지원형',
    message: '관광업 내 직무 전환과 타 산업 경력자의 관광 유입을 전직지원 방법론으로 돕는다',
    targetEvalIds: ['E-N5', 'E-N2'],
    neededEvidence: [
      { text: '전직지원 실적', cardId: 'C-R03', secured: true },
      { text: '관광 분야 경력전환 실적', cardId: null, secured: false },
      { text: '진단 기반 컨설팅 운영 실적', cardId: 'C-P01', secured: false },
    ],
    objections: ['관광 분야 경력전환 실적이 없다', '취업률 분모(1년 이내 취업의사자)와 대상이 맞지 않을 수 있다'],
    conditions: { people: '전직지원 경험 컨설턴트 2명 비상근 배치', budget: '경력전환 트랙 9,000천원', partners: '지역관광기업지원센터 협업' },
    failure: '경력전환 희망자 모집이 30명 미만이면 신규사업 실적 부족 → 일경험사업 연계로 대상 확대',
    verification: {
      q1: '경력자 유입이라는 새 문제를 다루지만 공사가 명시한 미스매칭과는 간접적으로 연결된다',
      q2: '방법론 근거는 있으나 관광 분야 실적이 없다',
      q3: '비상근 컨설턴트 시간 안에서 가능하다',
    },
    recommended: false,
    adjacentNotes: ['전직지원(기업 퇴직자·전역간부) 경험을 관광 분야 경력전환에 옮겨 온 것 — 직접 수행 아님'],
  },
  {
    id: 'ST-3',
    name: '관광직무 전문교육형',
    message: '관광 직무 교육을 센터 상주인력이 직접 운영(내재화)해 역량 불일치를 줄인다',
    targetEvalIds: ['E-N2', 'E-N5'],
    neededEvidence: [
      { text: '관광직무 교육과정 운영 실적', cardId: 'C-P03', secured: false },
      { text: '교육 운영이 가능한 상주인력', cardId: null, secured: false },
    ],
    objections: ['관광미래인재교육센터의 기존 교육과 중복된다', '교육이 취업 성과로 이어지는 연결이 약하다'],
    conditions: { people: '상주인력 2명 교육 운영 역량 확보(사내 연수)', budget: '교육 콘텐츠 개발 10,000천원', partners: '관광미래인재교육센터 시설 활용' },
    failure: '교육 수료자의 취업 연결이 낮으면 핵심지표(취업자 수) 기여가 불명확 → 매칭데이와 묶어 운영',
    verification: {
      q1: '교육 내재화라는 새 요구에 대응하지만 이름만 바뀐 교육으로 보일 위험이 있다',
      q2: '교육과정은 계획 단계이며 근거가 없다',
      q3: '상주인력 역량 확보에 시간이 걸린다',
    },
    recommended: false,
    adjacentNotes: ['생애설계·교육 영역의 교육 운영 경험을 관광직무 교육에 옮겨 온 것 — 직접 수행 아님'],
  },
];

const themes: WinTheme[] = [
  { id: 'WT-1', problem: '취업자 수만으로는 성과와 일자리의 질을 설명할 수 없다', solution: '취업률·알선취업률의 산식과 분모를 첫 달에 확정하고 월별로 관리한다', evidenceCardIds: ['C-K01', 'C-R02'] },
  { id: 'WT-2', problem: '수요 회복에도 구인·구직 미스매칭이 이어진다', solution: '관광기업 채용수요를 먼저 확보해 매칭데이와 1:1 알선으로 연결한다', evidenceCardIds: ['C-N01', 'C-R02'] },
  { id: 'WT-3', problem: '일반 일자리센터와 차별성이 부족하다', solution: '관광 현직 컨설턴트와 진단 기반 1:1 컨설팅을 결합한다', evidenceCardIds: ['C-H01', 'C-P01'] },
];

/* ───────── ⑤ 초안 ───────── */
const para = (id: string, text: string, cardIds: string[] = [], checkIds: string[] = [], planned = false): Paragraph => ({
  id,
  text,
  cardIds,
  checkIds,
  planned: planned || undefined,
});

const page = (
  id: string,
  evalId: string | null,
  headline: string,
  reqIds: string[],
  cardIds: string[],
  themeIds: string[],
  body: Paragraph[] = [],
): DraftPage => ({
  id,
  headline,
  reqIds,
  cardIds,
  evalId,
  themeIds,
  body,
  status: body.length ? '작성됨' : '헤드라인만',
  version: 1,
  updatedAt: T0,
  history: [],
});

const pages: DraftPage[] = [
  { ...page('P01', null, '평가항목 조견표', [], [], []), kind: '조견표', status: '작성됨' },
  /* 과업수행계획 (10점) */
  page('P02', 'E-N1', '공사가 이 사업으로 풀려는 문제는 세 가지입니다', ['R-06'], ['C-K01'], ['WT-1', 'WT-2'], [
    para('P02-1', '한국관광공사는 2026년 관광일자리센터 운영에서 세 가지 문제를 명시했습니다. 취업자 수 외에 일자리의 질을 보여 줄 지표가 부족하고, 수요 회복에도 구인·구직 미스매칭이 이어지며, 일반 일자리센터와 구별되는 관광 특화 서비스가 필요합니다.'),
    para('P02-2', '제이엠커리어는 세 문제를 신규 지표 관리, 채용수요 선확보, 관광 현직자 컨설팅으로 해결하겠습니다.', ['C-K01']),
    para('P02-3', '배점이 큰 신규사업과 사업관리에 제안의 절반 이상을 배정해 실행 방법과 예산, 지표를 함께 제시하겠습니다.'),
  ]),
  page('P03', 'E-N1', '채용수요를 먼저 확보해 미스매칭을 줄이겠습니다', ['R-06'], ['C-N01', 'C-R02'], ['WT-2'], [
    para('P03-1', '관광기업의 채용수요를 상반기에 먼저 확보하고, 확보한 수요에 맞춰 구직자를 준비시키는 순서로 센터를 운영하겠습니다.'),
    para('P03-2', '관광기업 채용 협력은 2월 수요조사와 연계해 참여 기업을 모으고, 협력 확약을 받는 대로 참여 기업 수를 제시하는 방안을 마련하겠습니다.', ['C-N01'], ['CK-06'], true),
    para('P03-3', '확보한 수요는 매칭데이 5회와 1:1 알선으로 연결해 알선취업률 10%를 달성하겠습니다.', ['C-R02']),
  ]),
  page('P04', 'E-N1', '추진 체계와 연간 로드맵', ['R-06', 'R-21'], ['C-I01'], ['WT-2']),
  page('P05', 'E-N1', '성과 목표: 취업자 수 301명과 신규 지표', ['R-16'], ['C-K01'], ['WT-1'], [
    para('P05-1', '관광일자리센터의 취업자 수는 2024년 260명, 2025년 280명으로 늘었습니다.', [], ['CK-02']),
    para('P05-2', '2026년에는 공사 목표인 취업자 수 301명을 달성하고, 신규 지표인 취업률 15%와 알선취업률 10%를 함께 관리하겠습니다.'),
    para('P05-3', '취업취약계층 취업자 수 100명은 일경험사업 연계와 지방 확대 프로그램으로 확보하겠습니다.', ['C-R02']),
  ]),
  page('P06', 'E-N1', '보고·산출물 관리 계획', ['R-21', 'R-22'], ['C-K01'], ['WT-1']),
  /* 과업수행능력 (15점) */
  page('P07', 'E-N2', '관광 고용서비스 전문성: 운영 경험과 전국 지사망', ['R-07'], ['C-R01', 'C-I01'], ['WT-2']),
  page('P08', 'E-N2', '1:1 취업컨설팅 운영 체계', ['R-07'], ['C-P01'], ['WT-2']),
  page('P09', 'E-N2', '진단 기반 컨설팅: 버크만 진단과 직무적성검사 연계', ['R-13'], ['C-P01'], ['WT-1']),
  page('P10', 'E-N2', '교육 역량 내재화: 상주인력이 직접 운영하는 관광직무 특강', ['R-09', 'R-26'], ['C-P03'], ['WT-2']),
  page('P11', 'E-N2', '찾아가는 현직자 멘토링과 지방 확대', ['R-10', 'R-11'], ['C-H01'], ['WT-2']),
  page('P12', 'E-N2', '홍보·마케팅: 관광인 포털과 SNS 연계', ['R-20'], ['C-P02'], ['WT-2']),
  page('P13', 'E-N2', '고용노동부 일경험사업 연계 운영', ['R-12'], ['C-R02'], ['WT-2']),
  /* 성과관리역량 (10점) */
  page('P14', 'E-N3', '신규 지표 산식과 분모 관리', ['R-16'], ['C-K01', 'C-R02'], ['WT-1'], [
    para('P14-1', '취업률은 RFP 산식대로 "취업자 수 ÷ 1년 이내 취업의사가 있다고 응답한 이용자 수"로 산출하겠습니다.'),
    para('P14-2', '분모가 되는 취업의사 응답은 첫 상담에서 표준 문항으로 받고, 월별로 분모와 분자를 함께 보고하겠습니다.', ['C-R02']),
    para('P14-3', '분모의 세부 기준(재방문자 중복 제거 등)은 착수보고 때 공사와 확정하는 방안을 마련하겠습니다.', [], ['CK-10'], true),
  ]),
  page('P15', 'E-N3', '알선취업률 10% 달성 경로', ['R-16', 'R-08'], ['C-R02'], ['WT-1', 'WT-2']),
  page('P16', 'E-N3', '취업취약계층·고용의 질 관리', ['R-16'], ['C-R02'], ['WT-1']),
  page('P17', 'E-N3', '성과 데이터 수집과 증빙 체계', ['R-07'], ['C-P02'], ['WT-1']),
  page('P18', 'E-N3', '위기관리 체계', ['R-18'], [], ['WT-1']),
  /* 사업관리역량 (20점) */
  page('P19', 'E-N4', '사업관리 체계: 상근 5명 조직과 역할', ['R-01', 'R-03'], ['C-H02'], ['WT-2']),
  page('P20', 'E-N4', 'PM(센터장) 역량과 직접 발표', ['R-03', 'R-04', 'R-23', 'R-24'], ['C-H02'], ['WT-2']),
  page('P21', 'E-N4', '비상주 컨설턴트 1,500시간 운영 방안', ['R-02', 'R-05', 'R-19'], ['C-H01'], ['WT-2'], [
    para('P21-1', '비상주 컨설턴트 1,500시간은 상·하반기 채용시즌에 60%를 집중 배정하겠습니다.'),
    para('P21-2', '컨설턴트는 관광분야 2년 이상 경력자로 구성하고, 현직 전문 컨설턴트 풀에서 분야별로 배정하는 방안을 마련하겠습니다.', ['C-H01'], ['CK-04'], true),
    para('P21-3', '모든 컨설팅은 일지로 남겨 4,500건의 증빙을 월별로 제출하겠습니다.'),
  ]),
  page('P22', 'E-N4', '컨설턴트 품질관리와 결원 대응', ['R-19'], ['C-H03'], ['WT-2'], [
    para('P22-1', '컨설팅 품질은 만족도 4.5점 이상을 기준으로 매월 점검하겠습니다.'),
    para('P22-2', '컨설턴트 결원 시 대체 인력 투입이 가능하다는 점을 계약서에 명시하겠습니다.'),
    para('P22-3', '회사의 취업컨설턴트 인력을 활용해 대체 인력 풀을 운영하는 방안을 마련하겠습니다.', ['C-H03'], ['CK-09'], true),
  ]),
  page('P23', 'E-N4', '예산 운영 계획', ['R-25'], ['C-K01'], ['WT-1']),
  page('P24', 'E-N4', '월별 추진 일정', ['R-21'], ['C-K01'], ['WT-1']),
  page('P25', 'E-N4', '핵심고객 확보: 관광인 유입률·이용률 제고', ['R-20'], ['C-P02'], ['WT-2']),
  page('P26', 'E-N4', '구인기업 확보·관리 방안', ['R-20'], ['C-N01'], ['WT-2']),
  page('P27', 'E-N4', '관광기업 수요조사 운영 계획', ['R-14'], ['C-K01'], ['WT-2']),
  /* 신규사업제안 (25점) */
  page('P28', 'E-N5', '신규사업: 관광기업 채용수요 선확보 프로그램', ['R-15'], ['C-N01'], ['WT-2'], [
    para('P28-1', '신규사업은 "관광기업 채용수요 선확보 프로그램"으로, 공사 특화프로그램 2건과 관광인서포터즈 전환 1건으로 구성하겠습니다.'),
    para('P28-2', '예산은 15,000천원 이내에서 14,800천원을 배정하고, 항목별 산출 근거를 함께 제시하겠습니다.', [], ['CK-07']),
    para('P28-3', '참여 관광기업은 2월 수요조사 응답 기업을 우선 대상으로 삼고, 협력 확약을 받는 대로 기업 수를 확정하는 방안을 마련하겠습니다.', ['C-N01'], ['CK-06'], true),
  ]),
  page('P29', 'E-N5', '특화프로그램 1: 관광기업 채용약정 매칭데이', ['R-15', 'R-08'], ['C-N01'], ['WT-2'], [
    para('P29-1', '채용약정 매칭데이는 기업이 채용 인원을 먼저 약정하고, 센터가 약정 인원에 맞춰 구직자를 사전 교육·추천하는 방식으로 운영하겠습니다.'),
    para('P29-2', '매칭데이는 RFP 기준 5회를 운영하고, 회당 약정 기업 5개사 이상을 목표로 하겠습니다.'),
    para('P29-3', '기업 모집에는 관광기업 채용 협력망을 활용하는 방안을 마련하겠습니다.', ['C-N01'], ['CK-06'], true),
  ]),
  page('P30', 'E-N5', '특화프로그램 2: 관광 경력전환 트랙', ['R-15'], ['C-R03'], ['WT-2']),
  page('P31', 'E-N5', '관광인서포터즈를 관광기업 탐방 서포터즈로 전환', ['R-15'], ['C-K01'], ['WT-2']),
  page('P32', 'E-N5', '신규사업 예산: 15,000천원 내 배분', ['R-15', 'R-25'], ['C-K01'], ['WT-1']),
  page('P33', 'E-N5', '신규사업 KPI와 산식', ['R-15', 'R-16'], ['C-K01'], ['WT-1'], [
    para('P33-1', '신규사업 KPI는 참여 기업 수, 약정 채용 인원, 알선취업자 수 세 가지로 관리하겠습니다.'),
    para('P33-2', '알선취업률은 "센터가 매칭한 기업에 취업한 취업자 수 ÷ 전체 취업자 수"로 산출하고, 신규사업에서 31명 이상을 알선 취업으로 연결하겠습니다.', ['C-K01']),
  ]),
  page('P34', 'E-N5', '신규사업 추진 일정', ['R-15'], ['C-K01'], ['WT-2']),
  page('P35', 'E-N5', '신규사업 실행 조직과 협력', ['R-15'], ['C-N01', 'C-N02'], ['WT-2']),
  page('P36', 'E-N5', '타 일자리센터와의 차별성', ['R-15'], ['C-H01', 'C-P01'], []),
  page('P37', 'E-N5', '신규사업 위험과 대응', ['R-15'], ['C-K01'], ['WT-2']),
  page('P38', 'E-N5', '기대 효과', ['R-15', 'R-16'], ['C-K01'], ['WT-1', 'WT-2']),
];

const outline: OutlineItem[] = [
  { evalId: 'E-N1', pages: 5, pageIds: ['P02', 'P03', 'P04', 'P05', 'P06'] },
  { evalId: 'E-N2', pages: 7, pageIds: ['P07', 'P08', 'P09', 'P10', 'P11', 'P12', 'P13'] },
  { evalId: 'E-N3', pages: 5, pageIds: ['P14', 'P15', 'P16', 'P17', 'P18'] },
  { evalId: 'E-N4', pages: 9, pageIds: ['P19', 'P20', 'P21', 'P22', 'P23', 'P24', 'P25', 'P26', 'P27'] },
  { evalId: 'E-N5', pages: 11, pageIds: ['P28', 'P29', 'P30', 'P31', 'P32', 'P33', 'P34', 'P35', 'P36', 'P37', 'P38'] },
];

const notes: Note[] = [
  { id: 'N-01', pageId: 'P03', kind: '작성 지시', content: '기업 확약 수를 확보하면 참여 기업 수를 수치로 넣을 것', createdAt: T0 },
  { id: 'N-02', pageId: 'P05', kind: '확인 필요', content: '2024년 취업자 수: RFP 258명 vs 과거 제안서 260명 — 원자료 확인', createdAt: T0 },
  { id: 'N-03', pageId: 'P18', kind: '작성 지시', content: '위기관리 근거 카드가 없음 — 위기 대응 사례(경험 지식 카드) 연결 필요', createdAt: T0 },
  { id: 'N-04', pageId: 'P22', kind: '검토 의견', content: '"~이 가능하다"는 RFP 금지 표현 — 단정형으로 수정', createdAt: T0 },
  { id: 'N-05', pageId: 'P36', kind: '작성 지시', content: '증명할 핵심 메시지 미연결 — WT-3 연결 검토', createdAt: T0 },
  { id: 'N-06', pageId: 'P21', kind: '확인 필요', content: '컨설턴트 풀의 규모와 계약 형태를 확인한 뒤 인원 명시', createdAt: T0 },
];

/* ───────── ⑥ 모의 평가 1회차 ───────── */
const r1 = (perspective: MockEvalResult['perspective'], evalId: string, grade: MockEvalResult['grade'], reason: string): MockEvalResult => ({
  round: 1,
  perspective,
  evalId,
  grade,
  reason,
});
const mockEval: MockEvalResult[] = [
  r1('평가위원', 'E-N1', 'B', '추진 전략은 명확하나 연간 로드맵의 월별 산출물이 부족하다'),
  r1('평가위원', 'E-N2', 'C', '관광일자리센터 운영 실적의 증빙이 없고 개인정보보호 방안이 빠졌다'),
  r1('평가위원', 'E-N3', 'D', '신규 지표 산식은 있으나 위기관리 방안이 독립적으로 제시되지 않았다'),
  r1('평가위원', 'E-N4', 'B', '인력·예산 구성은 구체적이나 품질관리 문장에 모호한 표현이 있다'),
  r1('평가위원', 'E-N5', 'C', '채용수요 선확보 모델은 타당하나 기업 확약 근거와 KPI 산식이 약하다'),
  r1('경쟁사', 'E-N1', 'B', '경쟁사도 같은 문제 3가지를 짚을 것 — 해법의 순서(수요 먼저)는 차별적이다'),
  r1('경쟁사', 'E-N2', 'D', '현 수행기관은 실제 운영 수치를 제시할 것 — 우리 운영 실적 증빙 부재가 대비된다'),
  r1('경쟁사', 'E-N3', 'C', '산식 관리 경험은 경쟁사도 제시 가능 — 분모 관리 방식이 차별점이 되려면 구체화 필요'),
  r1('경쟁사', 'E-N4', 'C', '관광기업 네트워크 규모를 수치로 제시하지 못하면 구인기업 확보 방안이 약해 보인다'),
  r1('경쟁사', 'E-N5', 'C', '차별성 메시지를 증명하는 페이지가 없다'),
  r1('사업책임자', 'E-N1', 'B', '실행 가능한 계획이다'),
  r1('사업책임자', 'E-N2', 'C', '컨설턴트 풀 계약 형태가 확인되지 않아 투입 약속이 불안정하다'),
  r1('사업책임자', 'E-N3', 'C', '취업률 분모 정의가 확정되지 않아 15% 약속의 근거가 약하다'),
  r1('사업책임자', 'E-N4', 'B', '1,500시간 월별 배정 근거를 보강하면 충분하다'),
  r1('사업책임자', 'E-N5', 'C', '신규사업 예산 배분이 확정되지 않았다'),
];

const weaknesses: Weakness[] = [
  { id: 'W-01', round: 1, perspective: '평가위원', evalId: 'E-N5', text: '신규사업의 관광기업 확약 근거가 없다', pageIds: ['P28', 'P29'], lossRate: 0.12, direction: '확약 기업 수를 제시하거나, 미확보 시 확보 일정과 대체 경로(수요조사 응답 기업)를 단계별로 제시', fixText: '협력 확약은 1월 말까지 1차 10개사, 3월 말까지 2차 10개사를 목표로 단계별로 받겠습니다.' },
  { id: 'W-02', round: 1, perspective: '평가위원', evalId: 'E-N3', text: '독립된 위기관리 페이지가 없다(과거 제안의 같은 약점)', pageIds: ['P18'], lossRate: 0.2, direction: '위기 유형(인력 결원·행사 취소·개인정보 사고)별 대응 절차와 보고 체계를 한 페이지로 제시', fixText: '인력 결원, 행사 취소, 개인정보 사고의 세 가지 위기 유형별로 24시간 안에 공사에 보고하고 대체 계획을 실행하겠습니다.' },
  { id: 'W-03', round: 1, perspective: '평가위원', evalId: 'E-N5', text: '신규사업 KPI의 목표값과 산식이 일부만 제시되었다', pageIds: ['P33'], lossRate: 0.08, direction: 'KPI 3종 모두에 목표값·산식·측정 시점을 표로 제시', fixText: '참여 기업 20개사, 약정 채용 60명, 알선취업자 31명을 분기별로 측정해 보고하겠습니다.' },
  { id: 'W-04', round: 1, perspective: '평가위원', evalId: 'E-N2', text: '개인정보보호 및 저작권법 관리방안(R-17)이 없다', pageIds: [], lossRate: 0.1, direction: 'R-17에 대응하는 페이지를 과업수행능력 장에 추가' },
  { id: 'W-05', round: 1, perspective: '평가위원', evalId: 'E-N4', text: 'RFP가 금지한 모호한 표현("~이 가능하다")이 있다', pageIds: ['P22'], lossRate: 0.05, direction: '단정형으로 수정', fixText: '컨설턴트 결원 시 5일 안에 대체 인력을 투입하겠습니다.' },
  { id: 'W-06', round: 1, perspective: '평가위원', evalId: 'E-N1', text: '2024년 취업자 수가 RFP(258명)와 다르다', pageIds: ['P05'], lossRate: 0.05, direction: 'RFP 수치(258명)로 통일하고 출처 표기', fixText: '2024년 취업자 수는 RFP 기준 258명입니다.' },
  { id: 'W-07', round: 1, perspective: '경쟁사', evalId: 'E-N2', text: '현 수행기관 대비 관광 운영 실적의 증빙이 약하다', pageIds: ['P07'], lossRate: 0.15, direction: '실적증명서를 확보해 운영 기간·성과를 수치로 제시, 미확보 시 위탁 운영 실적(확인됨) 중심으로 재구성', fixText: '국민취업지원제도 위탁 운영(2021~2025)의 취업률 관리 경험을 관광일자리센터 운영에 그대로 적용하겠습니다.' },
  { id: 'W-08', round: 1, perspective: '경쟁사', evalId: 'E-N5', text: '차별성 메시지(WT-3)를 증명하는 페이지가 없다', pageIds: ['P36'], lossRate: 0.1, direction: 'P36에 WT-3을 연결하고 차별점 비교표 작성' },
  { id: 'W-09', round: 1, perspective: '경쟁사', evalId: 'E-N4', text: '관광기업 네트워크 규모를 수치로 제시하지 못했다', pageIds: ['P26'], lossRate: 0.06, direction: '수요조사 대상 기업 수·박람회 참가 기업 수를 근거로 목표 제시', fixText: '일자리박람회 참가 기업과 수요조사 응답 기업을 구인기업 DB로 묶어 분기마다 갱신하겠습니다.' },
  { id: 'W-10', round: 1, perspective: '사업책임자', evalId: 'E-N4', text: '비상주 컨설턴트 1,500시간의 월별 배정 근거가 부족하다', pageIds: ['P21'], lossRate: 0.05, direction: '월별 배정표(채용시즌 집중)를 제시', fixText: '3~4월과 9~10월에 900시간, 나머지 달에 600시간을 배정하겠습니다.' },
  { id: 'W-11', round: 1, perspective: '사업책임자', evalId: 'E-N5', text: '신규사업 예산 배분이 확정되지 않았다', pageIds: ['P32'], lossRate: 0.06, direction: 'G4에서 예산 배분을 확정한 뒤 항목별 표로 제시', fixText: '매칭데이 8,000천원, 경력전환 트랙 4,300천원, 서포터즈 2,500천원으로 배분하겠습니다.' },
  { id: 'W-12', round: 1, perspective: '사업책임자', evalId: 'E-N3', text: '취업률 분모 정의가 확정되지 않았다', pageIds: ['P14'], lossRate: 0.1, direction: '분모 산정 기준(중복 제거, 응답 시점)을 표로 제시', fixText: '분모는 첫 상담 시점의 취업의사 응답자로 하고, 같은 사람의 재방문은 한 번만 셉니다.' },
];

const commitments: Commitment[] = [
  { id: 'CM-01', item: '상근 인력', value: '5명', check: '조직표 합계 5명 ≥ 기준 5명(RFP p.3)', checkOk: true, status: null },
  { id: 'CM-02', item: '비상주 컨설턴트 시간', value: '1,500시간', check: '월별 배정 합계 1,500시간 = 기준 1,500시간(RFP p.3)', checkOk: true, status: null },
  { id: 'CM-03', item: '신규사업 예산', value: '14,800천원', check: '8,000 + 4,300 + 2,500 = 14,800천원 ≤ 15,000천원(RFP p.6)', checkOk: true, status: '미확정', checkId: 'CK-07' },
  { id: 'CM-04', item: '취업자 수 목표', value: '301명', check: 'RFP 2026 목표 301명과 같음(RFP p.2)', checkOk: true, status: null },
  { id: 'CM-05', item: '취업률 목표', value: '15%', check: '분모(1년 이내 취업의사 응답자) 정의 미확정 — 검산 불가', checkOk: null, status: '미확정', checkId: 'CK-10' },
  { id: 'CM-06', item: '알선취업률 목표', value: '10%', check: '알선취업자 31명 ÷ 취업자 301명 = 10.3% ≥ 10%', checkOk: true, status: null },
];

const presentation: Presentation = {
  sections: [
    { title: '도입: 공사가 풀려는 세 가지 문제', minutes: 2, script: '공사가 명시한 세 문제 — 성과 지표, 미스매칭, 차별성 — 로 시작합니다.', themeIds: [] },
    { title: '해법 1: 채용수요를 먼저 확보합니다', minutes: 5, script: '관광기업의 채용수요를 먼저 확보하고 매칭데이와 1:1 알선으로 연결합니다. (핵심 메시지 WT-2)', themeIds: ['WT-2'] },
    { title: '해법 2: 신규 지표를 첫 달에 확정합니다', minutes: 4, script: '취업률·알선취업률의 산식과 분모를 첫 달에 확정하고 매월 보고합니다. (핵심 메시지 WT-1)', themeIds: ['WT-1'] },
    { title: '신규사업: 채용수요 선확보 프로그램', minutes: 5, script: '특화프로그램 2건과 서포터즈 전환 1건, 예산 14,800천원, KPI 3종을 설명합니다.', themeIds: ['WT-2', 'WT-1'] },
    { title: '사업관리: 인력·일정·위기관리', minutes: 3, script: '상근 5명, 비상주 1,500시간, 위기 유형별 대응을 설명합니다.', themeIds: [] },
    { title: '맺음', minutes: 1, script: '세 가지 약속을 다시 정리합니다.', themeIds: ['WT-1', 'WT-2'] },
  ],
  qna: [
    { q: '관광기업 확약 없이 채용수요를 어떻게 "선확보"합니까?', a: '2월 수요조사 응답 기업을 1차 대상으로 하고, 1월 말·3월 말 두 차례 확약을 받습니다. 상반기 확보가 목표의 50%에 못 미치면 7월에 경력전환 트랙으로 예산을 돌립니다.' },
    { q: '취업률 분모는 어떻게 관리합니까?', a: '첫 상담에서 표준 문항으로 취업의사를 받고, 같은 사람의 재방문은 한 번만 셉니다. 착수보고 때 공사와 기준을 확정합니다.' },
    { q: '비상근 컨설턴트의 관광분야 경력은 어떻게 보장합니까?', a: '관광분야 2년 이상 경력자만 배정하고, 경력증명서를 착수보고 때 제출합니다.' },
    { q: '관광일자리센터 운영 경험을 증빙할 수 있습니까?', a: '(확인 후 답변 — 실적증명서 확보 여부에 따라 답변을 정합니다)' },
    { q: '신규사업 예산이 15,000천원을 넘으면 어떻게 합니까?', a: '예산 범위 안에서 수량을 조정합니다. 현재 배분은 14,800천원입니다.' },
  ],
};

const deliverableFlags: Deliverable['flags'] = ['후보본', '추천안 기준'];
const deliverables: Deliverable[] = [
  { kind: '사업제안서 (DOCX·PPTX)', files: ['제안서.docx', '제안서.pptx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '평가항목 조견표', files: ['평가항목_조견표.xlsx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '요구사항 대응표', files: ['요구사항_대응표.xlsx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '전략 결정서', files: ['전략_결정서.docx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '모의 평가서', files: ['모의_평가서.docx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '확인 필요 목록', files: ['확인_필요_목록.xlsx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
  { kind: '발표 원고·예상 Q&A', files: ['발표_원고.docx'], createdAt: T0, baseVersion: 1, flags: deliverableFlags },
];

const checks: CheckItem[] = [
  { id: 'CK-01', kind: '실적', content: '관광일자리센터 운영 기간과 실적 증빙(실적증명서)', reason: '과업수행능력·유사업무 계량 평가의 핵심 근거인데 과거 제안서의 주장만 있다', cardIds: ['C-R01'], pageIds: ['P07'], status: '미해결' },
  { id: 'CK-02', kind: '수치 불일치', content: '2024년 취업자 수: RFP 258명 vs 과거 제안서 260명', reason: '수치 오기는 과거 심사에서 지적된 약점이다', cardIds: [], pageIds: ['P05'], status: '미해결' },
  { id: 'CK-03', kind: '기타', content: '전국 직영지사 21개·센터 6개의 현재 값', reason: '기준일이 2025.11로 오래되었다', cardIds: ['C-I01'], pageIds: ['P04', 'P07'], status: '미해결' },
  { id: 'CK-04', kind: '인력', content: '관광분야 현직 컨설턴트 풀의 규모와 계약 형태', reason: '비상주 컨설턴트 1,500시간 투입 약속의 근거다', cardIds: ['C-H01'], pageIds: ['P11', 'P21'], status: '미해결' },
  { id: 'CK-05', kind: '인력', content: 'PM 후보의 경력과 재직 증명', reason: 'PM 필수 요건(경력 2년 이상)과 재직증명서 제출 의무', cardIds: ['C-H02'], pageIds: ['P19', 'P20'], status: '미해결' },
  { id: 'CK-06', kind: '협력', content: '관광기업 채용 협력 확약서(참여 기업 수)', reason: '추천 전략의 핵심 근거인데 문서 근거가 없다', cardIds: ['C-N01'], pageIds: ['P03', 'P26', 'P28', 'P29'], status: '미해결' },
  { id: 'CK-07', kind: '가격', content: '신규사업 예산 배분(14,800천원) 확정', reason: 'G4 약속 목록의 미확정 수치', cardIds: [], pageIds: ['P28', 'P32'], status: '미해결' },
  { id: 'CK-08', kind: '협력', content: '관계사 제이엠코아 서치펌 연계의 활용 범위', reason: '별도 법인 — 직접 실적으로 합산 금지, 협력 범위 확인 필요', cardIds: ['C-N02'], pageIds: ['P35'], status: '미해결' },
  { id: 'CK-09', kind: '인력', content: '취업컨설턴트 275명의 현재 값', reason: '대체 인력 풀 운영의 근거, 기준일 2025.11', cardIds: ['C-H03'], pageIds: ['P22'], status: '미해결' },
  { id: 'CK-10', kind: '기타', content: '취업률 분모(1년 이내 취업의사 응답자) 정의', reason: 'G4 약속 목록의 미확정 수치 — 취업률 15% 검산 불가', cardIds: [], pageIds: ['P14'], status: '미해결' },
  { id: 'CK-11', kind: '실적', content: '버크만 진단 기반 컨설팅의 운영 실적', reason: '진단 기반 컨설팅 강점의 근거', cardIds: ['C-P01'], pageIds: ['P09'], status: '미해결' },
];

export const seedTourismData = (): BidData => ({
  sources,
  humanInputs: [],
  rfp,
  fit,
  strengths,
  evidenceDecisions: {},
  strategies,
  selectedStrategyId: null,
  draftBasisStrategyId: 'ST-1',
  themes,
  outline,
  pages,
  notes,
  mockEval,
  weaknesses,
  commitments,
  deliverables,
  presentation,
  checks,
  decisions: [],
});

/** 분량 초과 시나리오(FE-09)용 추가 페이지 */
export const overLimitPages = (): DraftPage[] =>
  ['P39', 'P40', 'P41', 'P42'].map((id, i) => ({
    ...page(id, 'E-N5', `(분량 초과 예시) 신규사업 보충 자료 ${i + 1}`, ['R-15'], ['C-K01'], ['WT-2']),
    scenarioExtra: true,
  }));
