import type { Bid, BidData, StageState } from '../../types';
import { STAGES } from '../../types';
import { seedProfile } from './profile';
import { seedTourismData } from './tourism';

export const emptyBidData = (): BidData => ({
  sources: [],
  humanInputs: [],
  rfp: null,
  fit: null,
  strengths: null,
  evidenceDecisions: {},
  strategies: null,
  selectedStrategyId: null,
  draftBasisStrategyId: null,
  themes: null,
  outline: null,
  pages: null,
  notes: [],
  mockEval: null,
  weaknesses: [],
  commitments: null,
  deliverables: null,
  presentation: null,
  checks: [],
  decisions: [],
});

export const waitingStages = (): StageState[] => STAGES.map((s) => ({ no: s.no, status: '대기' }));

const doneStages = (): StageState[] =>
  STAGES.map((s, i) => ({ no: s.no, status: '완료', finishedAt: `2026-12-03T18:${String(5 + i * 2).padStart(2, '0')}:00+09:00` }));

export const TOURISM_BID_ID = 'tourism-2026';

export const seedBids = (): Bid[] => [
  {
    id: TOURISM_BID_ID,
    name: '2026 관광일자리센터 및 취업지원서비스 운영 대행',
    client: '한국관광공사',
    deadline: '2026-12-10',
    createdAt: '2026-12-03T17:55:00+09:00',
    stages: doneStages(),
    run: null,
    runCount: 1,
    draftVersion: 1,
    isSample: true,
  },
  {
    id: 'seoul-midcareer-2026',
    name: '(예시) 2026 중장년 경력전환 일자리 지원 운영',
    client: '(예시) 서울특별시',
    deadline: '2026-11-28',
    createdAt: '2026-11-20T10:00:00+09:00',
    stages: waitingStages(),
    run: null,
    runCount: 0,
    draftVersion: 0,
    isSample: true,
  },
];

export const seedData = (): Record<string, BidData> => ({
  [TOURISM_BID_ID]: seedTourismData(),
  'seoul-midcareer-2026': emptyBidData(),
});

export { seedProfile };
