/**
 * 데이터 계약 (PRD v1.1 8절)
 * 화면과 백엔드가 주고받는 데이터의 모양. 예시 데이터(src/data/seed)는 이 모양을 그대로 따른다.
 * B단계에서 모양을 바꿔야 하면 PRD 8절을 먼저 고치고 이 파일을 고친다.
 */

/* ───────── 공통 ───────── */
export type ISODate = string; // 2026-12-04T09:00:00+09:00 또는 2026-12-04
/** 원문 쪽수. null = 미추출 */
export type PageNo = number | null;

export const STAGES = [
  { no: 1, name: 'RFP 분석' },
  { no: 2, name: '사업영역 매칭' },
  { no: 3, name: '특장점 도출' },
  { no: 4, name: '차별화 전략' },
  { no: 5, name: '제안서 작성' },
  { no: 6, name: '모의 평가·보강' },
  { no: 7, name: '출력' },
] as const;

export type StageStatus = '대기' | '진행 중' | '완료' | '실패';
export interface StageState {
  no: number;
  status: StageStatus;
  finishedAt?: ISODate;
  error?: string;
  /** B단계: 앞 단계만 다시 실행해서 이 단계의 결과가 낡았음 ("다시 실행 필요", BE-11) */
  stale?: boolean;
  startedAt?: ISODate;
}

/** 진행 중인 실행(A단계는 시간 지연으로 흉내 낸다) */
export interface PipelineRun {
  runNo: number;
  fromStage: number;
  startedAt: number; // epoch ms
  stageMs: number;
  failStage?: number;
  failReason?: string;
}

export type Gate = 'G1' | 'G2' | 'G3' | 'G4' | 'G5';
export const GATES: { gate: Gate; name: string; stage: number }[] = [
  { gate: 'G1', name: '입찰 참여', stage: 2 },
  { gate: 'G2', name: '회사 근거 사용', stage: 3 },
  { gate: 'G3', name: '차별화 전략', stage: 4 },
  { gate: 'G4', name: '가격·수행조건', stage: 6 },
  { gate: 'G5', name: '최종 제출', stage: 7 },
];

/* ───────── 입찰 ───────── */
export interface Bid {
  id: string;
  name: string; // 사업명
  client: string | null; // 발주기관
  deadline: ISODate | null; // 제출 마감일 (null = 미추출/미입력)
  createdAt: ISODate;
  stages: StageState[];
  run: PipelineRun | null;
  runCount: number;
  draftVersion: number; // 초안 판 (페이지가 바뀔 때마다 +1)
  isSample: boolean;
  /** B단계: 실제 실행 상태 (A단계의 run 흉내 대신) */
  job?: { runNo: number; fromStage: number; toStage: number; currentStage: number | null; startedAt: ISODate; finishedAt?: ISODate; status: '진행 중' | '완료' | '실패' } | null;
  /** B단계: 첫 전체 초안까지 걸린 시간 등 (BE-11) */
  metrics?: { firstDraftMs?: number; firstDraftAt?: ISODate };
}

/* ───────── 원본 자료·사람의 입력 (source/) ───────── */
export type SourceCategory = '필수' | '권장' | '선택';
export type SourceKind =
  | 'RFP'
  | '입찰공고문'
  | '과업지시서'
  | '평가표'
  | '질의응답 회신'
  | '과거 제안서'
  | '평가 결과'
  | '발주기관 공개자료';
export interface SourceFile {
  id: string;
  fileName: string;
  category: SourceCategory;
  kind: SourceKind;
  format: string; // PDF, HWP, DOCX …
  size: number;
  registeredAt: ISODate;
  /** B단계: 등록 직후 원본 해시 (source/ 불변 확인, BE-01) */
  sha256?: string;
  /** B단계: 개인정보로 보이는 내용 경고 (BE-13) */
  warnings?: string[];
  /** B단계: 가격 원본 — AI로 보내지 않는다 (BE-13) */
  priceOriginal?: boolean;
  /** B단계: 추출 보고 (BE-02) */
  extraction?: { totalPages: number; extractedPages: number; failed: { page: number | null; reason: string }[] };
}
export interface HumanInput {
  field: '현장 경험' | '발주기관 판단';
  content: string;
  author: string;
  writtenAt: ISODate;
}

/* ───────── ① RFP 분석 (1_rfp/) ───────── */
export type ReqType = '필수' | '목표' | '우대';
export interface Requirement {
  id: string;
  text: string;
  type: ReqType;
  page: PageNo;
  quote: string; // 원문 인용
}
export interface EvalItem {
  id: string;
  name: string;
  points: number;
  kind: '기술' | '계량' | '비계량' | '가격';
  parentId: string | null;
  page: PageNo;
  criteria: string[];
}
export interface Condition {
  id: string;
  group: '제출 조건' | '기준값' | '일정' | '참가자격';
  item: string;
  value: string | null; // null = 미추출
  numeric?: number; // 규칙 검사용 수치 기준
  unit?: string;
  page: PageNo;
  quote?: string;
  note?: string;
  /** B단계: 규칙 검사가 본문에서 이 기준값과 견줄 수치를 찾는 방법 (BE-03이 뽑고 BE-08이 쓴다) */
  match?: { keywords: string[]; unit: string; compare: 'gte' | 'lte' | 'eq' };
}
export interface Intent {
  question: string;
  interpretation: string;
  pages: number[];
}
export interface Mismatch {
  id: string;
  item: string;
  values: { value: string; source: string; page: PageNo }[];
  /** 규칙 검사(수치 불일치)용: 본문에서 기준과 다른 값을 찾는 정규식 */
  pattern?: string;
  reference?: string; // 기준으로 삼을 값(RFP)
}
export interface OverviewField {
  label: string;
  value: string | null;
  page: PageNo;
}
export interface ChangeItem {
  item: string;
  detail: string;
  page: PageNo;
}
export interface RfpAnalysis {
  overview: OverviewField[];
  requirements: Requirement[];
  evalItems: EvalItem[];
  conditions: Condition[];
  intents: Intent[];
  changes: ChangeItem[];
  mismatches: Mismatch[];
  problems: { text: string; page: PageNo }[]; // 발주기관이 명시한 문제
}

/* ───────── ②③ 적합도·강점 (2_fit/) ───────── */
export type EvalVerdict = '고득점 가능' | '집중 보완' | '감점 위험' | '확인 필요';
export interface FitSummary {
  eligibility: { item: string; verdict: '충족' | '확인 필요' | '미충족'; cardIds: string[]; page: PageNo; note: string }[];
  directAreas: { area: string; reason: string; cardIds: string[] }[];
  adjacentAreas: { area: string; use: string; cardIds: string[] }[];
  gaps: { text: string; reqIds: string[] }[];
  risks: { text: string; level: '높음' | '중간' | '낮음' }[];
  evalVerdicts: { evalId: string; verdict: EvalVerdict; reason: string }[];
}
export type EvidenceDecision = '채택' | '제외' | '보류';
export interface Strength {
  id: string;
  evalId: string;
  text: string;
  cardIds: string[];
  reasons: { relevance: string; evidence: string; inimitability: string; recency: string };
}

/* ───────── ④ 전략 (3_strategy/) ───────── */
export interface Strategy {
  id: string;
  name: string;
  message: string;
  targetEvalIds: string[];
  neededEvidence: { text: string; cardId: string | null; secured: boolean }[];
  objections: string[];
  conditions: { people: string; budget: string; partners: string };
  failure: string;
  verification: { q1: string; q2: string; q3: string };
  recommended: boolean;
  recommendReason?: string;
  adjacentNotes: string[]; // 인접 영역에서 옮겨 온 부분 → "직접 수행 아님"
}
export interface WinTheme {
  id: string;
  problem: string;
  solution: string;
  evidenceCardIds: string[];
}

/* ───────── ⑤ 초안 (4_draft/) ───────── */
export interface OutlineItem {
  evalId: string;
  pages: number; // 배정 쪽수
  pageIds: string[];
}
export interface Paragraph {
  id: string;
  text: string;
  cardIds: string[]; // 이 문장이 기대는 근거
  checkIds: string[]; // 관련 확인 필요 항목
  planned?: boolean; // 근거 미확인으로 계획 문체로 낮춰 씀
}
export type PageStatus = '작성됨' | '헤드라인만' | '작성 불가' | '다시 작성 필요';
/** 페이지 시각 자료의 유형 — 출력(DOCX·PPTX)에서 유형마다 다른 배치로 그린다 */
export const VISUAL_LAYOUTS = ['추진 체계도', '로드맵', '지표표', '조직도', '절차', '비교표', '핵심 요약'] as const;
export type VisualLayout = (typeof VISUAL_LAYOUTS)[number];
/**
 * 페이지 시각 자료 (BE-07). 본문과 같은 근거 통제를 거친다.
 * - 추진 체계도·조직도·절차·핵심 요약: items (조직도는 첫 항목이 맨 위)
 * - 로드맵: items의 label = 기간(예: "1~2월"), detail = 활동
 * - 지표표·비교표: table
 */
export interface PageVisual {
  layout: VisualLayout;
  title: string;
  items: { label: string; detail: string }[];
  table: { head: string[]; rows: string[][] } | null;
  planned?: boolean; // 미확인 근거에 기댄 내용이 있어 계획으로 표시
}
export interface PageVersion {
  version: number;
  headline: string;
  body: Paragraph[];
  visual?: PageVisual | null;
  updatedAt: ISODate;
  reason: string;
}
export interface DraftPage {
  id: string;
  kind?: '조견표' | '본문';
  headline: string;
  reqIds: string[];
  cardIds: string[];
  evalId: string | null;
  themeIds: string[];
  body: Paragraph[];
  visual?: PageVisual | null; // 표·도식 1개 (B단계)
  status: PageStatus;
  version: number;
  updatedAt: ISODate;
  history: PageVersion[]; // 이전 판들
  needsRewrite?: string; // 다시 작성 필요 사유
  scenarioExtra?: boolean; // 분량 초과 시나리오로 추가된 페이지
}
export interface Note {
  id: string;
  pageId: string;
  kind: '확인 필요' | '작성 지시' | '검토 의견';
  content: string;
  createdAt: ISODate;
}

/* ───────── ⑥ 검수 (5_eval/) ───────── */
export interface RuleCheckResult {
  id: string;
  item: string;
  verdict: '통과' | '위반' | '검사 못 함';
  standard: string | null;
  standardSource: { label: string; page: PageNo } | null;
  actual: string;
  pageIds: string[];
}
export type Perspective = '평가위원' | '경쟁사' | '사업책임자';
export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';
export interface MockEvalResult {
  round: number;
  perspective: Perspective;
  evalId: string;
  grade: Grade;
  reason: string;
}
export type WeaknessDecision = '채택' | '수정' | '기각';
export interface Weakness {
  id: string;
  round: number;
  perspective: Perspective;
  text: string;
  evalId: string;
  pageIds: string[];
  lossRate: number; // 배점 대비 손실 추정 비율
  direction: string;
  fixText?: string; // (예시) 반영 시 본문에 더해질 문장
  decision?: WeaknessDecision;
  reason?: string;
  modifiedDirection?: string; // 판단이 "수정"일 때 사람이 고친 수정 방향
  decidedBy?: string;
  decidedAt?: ISODate;
  appliedInRound?: number;
}
export interface Commitment {
  id: string;
  item: string;
  value: string;
  check: string; // 검산 결과
  checkOk: boolean | null; // null = 검산 불가
  status: '확정' | '수정' | '미확정' | null;
  checkId?: string; // 관련 확인 필요
}

/* ───────── ⑦ 출력 (6_out/) ───────── */
export type DeliverableKind =
  | '사업제안서 (DOCX·PPTX)'
  | '평가항목 조견표'
  | '요구사항 대응표'
  | '전략 결정서'
  | '모의 평가서'
  | '확인 필요 목록'
  | '제출 조건 최종 점검표'
  | '발표 원고·예상 Q&A';
export interface Deliverable {
  kind: DeliverableKind;
  files: string[];
  createdAt: ISODate;
  baseVersion: number; // 기준 판(초안 판)
  flags: ('후보본' | '추천안 기준')[];
}
export interface Presentation {
  sections: { title: string; minutes: number; script: string; themeIds: string[] }[];
  qna: { q: string; a: string }[];
}

/* ───────── 공통: 확인 필요·결정 ───────── */
export type CheckKind = '실적' | '인력' | '가격' | '협력' | '수치 불일치' | '기타';
export type CheckStatus = '미해결' | '값 입력' | '확인 완료' | '사용 안 함';
export interface CheckItem {
  id: string;
  kind: CheckKind;
  content: string; // 무엇을 확인해야 하는가
  reason: string; // 왜 필요한가
  cardIds: string[];
  pageIds: string[];
  status: CheckStatus;
  value?: string;
  resolvedBy?: string;
  resolvedAt?: ISODate;
}
export interface Decision {
  id: string;
  gate: Gate;
  who: string;
  at: ISODate;
  version: string; // 어느 판
  what: string;
  why: string;
  openIssues?: string[]; // G5: 그 시점의 미해결 문제
}

/* ───────── 프로필 (profile/) ───────── */
export type CardType = '사업영역' | '실적' | '인력' | '프로그램·솔루션' | '인프라·인증' | '협력 네트워크' | '경험 지식';
export type CardUsage = '적격·계량' | '일반 경험' | '참고';
export type CardStatus = '확인됨' | '미확인' | '사용 금지';
export interface CardHistory {
  at: ISODate;
  by: string;
  from: CardStatus;
  to: CardStatus;
  evidence?: string;
  note?: string;
}
export interface ProfileCard {
  id: string;
  type: CardType;
  title: string;
  fields: Record<string, string>; // 종류별 항목 (PLAN 3.2)
  usage: CardUsage;
  status: CardStatus;
  baseDate: string; // YYYY-MM
  entity: string; // 수행 법인
  evidence?: { by: string; kind: string; location: string; at: ISODate };
  source?: string; // 추출 출처
  history: CardHistory[];
}
export interface BusinessArea {
  id: string;
  name: string;
  details: string[];
  rfpTypes: string[];
  cardIds: string[];
  separateEntity?: boolean;
}
export interface Profile {
  areas: BusinessArea[];
  cards: ProfileCard[];
}

/* ───────── 입찰 1건의 작업 데이터 ───────── */
export interface BidData {
  sources: SourceFile[];
  humanInputs: HumanInput[];
  rfp: RfpAnalysis | null;
  fit: FitSummary | null;
  strengths: Strength[] | null;
  evidenceDecisions: Record<string, EvidenceDecision>;
  strategies: Strategy[] | null;
  selectedStrategyId: string | null;
  draftBasisStrategyId: string | null; // 초안이 기준으로 삼은 전략
  themes: WinTheme[] | null;
  outline: OutlineItem[] | null;
  pages: DraftPage[] | null;
  notes: Note[];
  mockEval: MockEvalResult[] | null;
  weaknesses: Weakness[];
  commitments: Commitment[] | null;
  deliverables: Deliverable[] | null;
  presentation: Presentation | null;
  checks: CheckItem[];
  decisions: Decision[];
  /** B단계: 다른 입찰의 G2 승인 이력 (BE-12). 카드 ID → 표시 */
  /** B·C단계: 서버가 계산한 규칙 검사 결과(BE-08). 있으면 화면은 이것을 그대로 보여 준다 */
  ruleChecks?: RuleCheckResult[] | null;
  priorApprovals?: Record<string, '이전 승인 있음' | '다시 확인 필요'>;
}

/** 화면 상태 4종 (FE-00) */
export type Resource<T> =
  | { status: 'loading' }
  | { status: 'error'; error: string; retry: () => void }
  | { status: 'ready'; data: T };
