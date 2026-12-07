# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

JM Career(제이엠커리어)의 공공 입찰 제안서 작성 지원 솔루션. 사양의 기준 문서는 `PRD_v1.1.md`(기능별 완료 조건 체크리스트 포함)이고, 배경 설계는 `PLAN_v.1.1.md`다. 사용자와 UI 문구는 한국어다.

- **A단계 (현재 완료)**: `web/` 프론트엔드만 있다. 관광일자리센터 2026 사례의 예시 데이터로 동작하며 서버도 AI 호출도 없다.
- **B단계 (구현)**: `server/` 백엔드(PRD 6절). Node + Hono + Python 추출기, AI는 Claude Code CLI(`claude -p`) 호출. 자세한 것은 `server/README.md`, 데이터 보호 운영지침은 `server/OPERATIONS.md`.
- **C단계 (통합)**: 화면은 설정 하나로 예시 데이터 또는 실제 서버를 쓴다(`VITE_DATA_SOURCE`, `web/.env.backend`). 사람이 확인할 항목(PRD 7절)은 남아 있다.
- 기능 하나를 끝내면 PRD의 해당 FE/BE 절에 있는 `- [ ]`를 `- [x]`로 바꾸고, 제목 아래에 `> ✅ **구현 완료** — <단계> (<날짜>). <확인 방법>`을 붙인다. 5.15 워크스루처럼 사람이 확인해야 하는 항목은 체크하지 않는다.
- `ref1/`(RFP·과거 제안서 원본), `ref2/`, `ref3/`, `docs/`는 참고 자료다. 개인정보·가격 원본이 들어 있으므로 외부로 올리지 않는다.

## Commands (run in `web/`)

```
npm run dev          # Vite dev server, http://localhost:5173 (예시 데이터)
npm run dev:backend  # 실제 서버 연결 — server를 먼저 켠다(/api → 127.0.0.1:8787)
npm run typecheck  # tsc -b --noEmit (strict, noUnusedLocals/Parameters)
npm run build      # tsc -b && vite build
```

Server (run in `server/`):

```
npm run dev        # http://127.0.0.1:8787 (JM_AI=off 이면 AI 없이)
npm run typecheck
npx tsx test/b1_storage.ts   # AI 없는 저장·추출 시험 (빠름)
npx tsx test/full.ts         # ①~⑦ 전체 흐름 시험 (Claude 실제 호출, 수십 분)
```

시험 결과와 임시 데이터는 `server/test/.tmp/`(저장소 제외)에 남는다. 저장소에는 린터와 테스트 러너가 없다. A단계는 Playwright 스크립트를 세션 임시 폴더에서 dev server에 대고 돌려 확인했다(저장소에 포함되지 않음).

## Architecture (`web/src`)

React 19 + TypeScript + Vite + react-router-dom 7 + zustand.

- **라우팅은 `createHashRouter`** (`App.tsx`). 입찰·화면·탭·선택 페이지·열린 서랍을 URL에 담아 새로 고침해도 유지한다. 예: `#/bids/:bidId/3?tab=pages&page=P21`, `?panel=checks|decisions`, `?card=C-H01`(카드 상세 서랍). 화면 이동은 query 파라미터로 한다.
- **데이터 접근 지점은 `data/api.ts` 하나다.** 화면은 여기의 hook(`useBidList`, `useBid`, `useProfile`, `useCards`, …)과 `api.*` 액션만 쓴다. `DATA_SOURCE`에 따라 예시(`mockStore.ts`) 또는 서버(`data/backend.ts`)를 쓴다. 액션은 Promise를 돌려주므로 결과가 필요하면 `await` 한다. 서버 쪽은 받은 데이터를 클라이언트 저장소에 두고, 쓰기 뒤 다시 읽고, 진행 중이면 2초마다 상태를 읽는다. 새 액션은 `backend.ts`와 예시 쪽(`api.ts`의 `sampleActions`)에 같은 이름으로 둔다.
- **`data/mockStore.ts`**: localStorage(`jm-proposal-sample-v1`)에 저장되는 zustand 스토어와 모든 변경 액션. 결정 기록, 판 이력, 시나리오 토글(빈 상태, 불러오기 오류, ④단계 실패, 분량 초과)도 여기서 처리한다. 예시 데이터를 바꾼 뒤에는 화면의 시나리오 → 초기화(또는 localStorage 삭제)를 해야 반영된다.
- **`data/seed/`**: 예시 데이터. `tourism.ts`의 수치·쪽수·인용은 실제 2026 RFP PDF에서 옮긴 것이고 검사 기준으로 쓰인다. 예: 본문 40쪽 제한, 요구 R-17 누락, 258명/260명 수치 불일치, P22의 금지 표현, P18·P36 연결 누락. 함부로 바꾸지 않는다.
- **`types.ts`**: PRD 8절 데이터 계약을 그대로 옮긴 타입. 계약이 바뀌면 PRD와 함께 바꾼다.
- **`data/pipeline.ts`**: 7단계 실행을 `run.startedAt` 기준 시간 계산으로 흉내 낸다(`deriveStages`). 그래서 새로 고침해도 진행 상태가 맞다. `usePipelineCommitter`(App에 있음)가 끝난 실행을 확정한다. 판단 게이트 G1~G5는 단계 2·3·4·6·7에 붙는다.
- **`data/derive.ts`**: 저장하지 않고 계산하는 값을 모아 둔다. 규칙 검사(`ruleChecks`, AI 없음, 기준값은 RFP 분석서에서만 가져옴), 문단 표시(`paragraphMark`: 미확인, 사용 금지, G2 제외, 다시 쓰기 가능), 페이지 상태(`pageStatus`: 연결 누락이면 작성 불가), 성명 마스킹, 낡은 카드(12개월 이상), 미해결 요약(`openSummary`: 후보본 판정)이 있다. 새 표시 규칙도 상태로 저장하지 말고 여기에 계산으로 둔다.
- **`data/exporters.ts`**: A단계 예시 내려받기 파일(.doc/.csv/.txt)을 만든다. 내부 메모를 넣지 않고 성명을 가린다.
- **화면**: `pages/BidWorkspace.tsx`가 진행 표시, 화면 탭, 서랍을 맡는다. 화면 1~4는 `Screen1..4.tsx`이고, 화면 3의 목차·페이지 편집은 `Draft.tsx`에 있다. 공통 표시 컴포넌트(상태 태그, `ReasonModal`, `Section`, `Async` 등)는 `components/ui.tsx`에 있다.

## Product rules the UI must keep (PRD)

- 상태 표시는 색만 쓰지 않고 색·기호·글자를 함께 쓴다. 디자인 시스템은 `docs/design_system.png`이고, 토큰(컬러 단계, 타이포 스케일, 8pt 간격, 반경)은 `styles.css`의 `:root`에 있다(Primary #1F38BF, 국문 Pretendard, 영문 Hanken Grotesk). 심볼(`BrandMark`, 원본 `src/assets/jm-logo.png`), 라인 아이콘(`Icon`), 그라데이션 머리(`PageHero`)는 `components/ui.tsx`에 있다. 새 색·크기는 하드코딩하지 말고 토큰을 쓴다.
- 사람의 판단(G1~G5, 약점 채택·수정·기각, 카드 상태 변경)은 이유를 적어야 저장된다. 결정 기록은 사내 공식 결재를 대체하지 않는다.
- "확인됨"이 아닌 카드에 기댄 문장은 확정 표현으로 쓰지 않고 표시한다. 본문 영역과 내부 메모 영역을 섞지 않는다.
- 관계사(위너스제이엠, 제이엠코아, 미래솔)는 별도 법인이다. 자사 직접 실적으로 합산하지 않고, 이런 카드의 기본 용도는 "참고"다.
- 발주기관에 제출·전송하는 기능은 만들지 않는다(G5는 기록만 한다). 모의 평가는 "내부 지표 — 실제 점수 예측 아님"으로 표시한다.
