import type { ReactNode } from 'react';
import { Link, Navigate, NavLink, useParams, useSearchParams } from 'react-router-dom';
import { api, DATA_SOURCE, useBid, useCards } from '../data/api';
import type { BidView } from '../data/api';
import { fmt, openSummary } from '../data/derive';
import { gateStates, stageStatus } from '../data/pipeline';
import { GATES, STAGES } from '../types';
import { Async, Empty, ErrorState, Loading, Notice, SampleBadge, Tag } from '../components/ui';
import { circled, DeadlineTag } from './BidList';
import Screen1 from './Screen1';
import Screen2 from './Screen2';
import Screen3 from './Screen3';
import Screen4 from './Screen4';
import ChecksPanel from '../components/ChecksPanel';
import DecisionsPanel from '../components/DecisionsPanel';

export const SCREENS = [
  { no: 1, name: '자료 등록', sub: '입력' },
  { no: 2, name: '분석·매칭', sub: '①②③' },
  { no: 3, name: '전략·초안', sub: '④⑤' },
  { no: 4, name: '검수·출력', sub: '⑥⑦' },
];
/** 단계 결과가 보이는 화면과 탭 */
export const STAGE_LINK: Record<number, string> = { 1: '2?tab=rfp', 2: '2?tab=fit', 3: '2?tab=strengths', 4: '3?tab=strategy', 5: '3?tab=outline', 6: '4?tab=rules', 7: '4?tab=outputs' };

function ProgressBar({ view }: { view: BidView }) {
  const gs = gateStates(view.stages, view.data.decisions);
  const base = `/bids/${view.bid.id}/`;
  return (
    <div className="progress" aria-label="진행 표시줄">
      {STAGES.map((s) => {
        const st = view.stages.find((x) => x.no === s.no)!;
        const gate = GATES.find((g) => g.stage === s.no);
        const cls = `step s-${st.status.replace(' ', '')}`;
        const inner = (
          <>
            <span className="step-no"><span className="step-num">{s.no}</span>단계</span>
            <span className="step-name">{s.name}</span>
            <span className="row" style={{ gap: 4 }}>
              {st.status === '완료' ? <Tag tone="success" sym="✓">완료</Tag> : st.status === '진행 중' ? <Tag tone="primary" sym="▶">진행 중</Tag> : st.status === '실패' ? <Tag tone="error" sym="✕">실패</Tag> : <Tag tone="neutral" sym="…">대기</Tag>}
              {gate && gs[gate.gate] === '판단 필요' && <Tag tone="tertiary" sym="!">{gate.gate} 판단 필요</Tag>}
              {gate && gs[gate.gate] === '결정됨' && <Tag tone="success" sym="✓">{gate.gate} 결정됨</Tag>}
            </span>
            {st.status === '진행 중' && <span className="bar"><span /></span>}
          </>
        );
        return st.status === '완료' ? (
          <Link key={s.no} to={base + STAGE_LINK[s.no]} className={cls} style={{ color: 'inherit', textDecoration: 'none' }} title="결과 보기">{inner}</Link>
        ) : (
          <div key={s.no} className={cls}>{inner}</div>
        );
      })}
    </div>
  );
}

function FailureNotice({ view }: { view: BidView }) {
  const failed = view.stages.find((s) => s.status === '실패');
  if (!failed) return null;
  return (
    <Notice tone="error">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <strong>{circled(failed.no)} {STAGES[failed.no - 1].name} 단계에서 실패했습니다.</strong>
          <div>이유: {failed.error ?? '알 수 없음'}</div>
          <div className="small">완료된 단계(①~{circled(failed.no - 1)})의 결과는 그대로 볼 수 있습니다.</div>
        </div>
        <button className="btn" onClick={() => api.startRun(view.bid.id, failed.no)}>↻ 이 단계부터 다시 실행</button>
      </div>
    </Notice>
  );
}

/** 단계 결과를 보여 주기 전에 상태를 확인한다: 대기 / 진행 중 / 실패 / 완료 */
export function StageGate({ view, stage, has, children }: { view: BidView; stage: number; has: boolean; children: ReactNode }) {
  const s = stageStatus(view.stages, stage);
  const label = `${circled(stage)} ${STAGES[stage - 1].name}`;
  if (s === '진행 중') return <Loading label={`${label} 진행 중… 끝나면 결과가 여기에 나타납니다.`} />;
  if (s === '실패') return <ErrorState error={`${label} 단계가 실패해 결과가 없습니다. 위의 "이 단계부터 다시 실행"을 누르세요.`} />;
  if (s === '대기') {
    const running = view.stages.some((x) => x.status === '진행 중');
    return (
      <Empty
        next={running ? `앞 단계가 끝나면 ${label} 단계가 이어서 진행됩니다.` : <>화면 1에서 RFP를 등록하고 "제안 시작"을 누르세요. {label} 결과가 여기에 나타납니다.</>}
        action={!running && <Link className="btn secondary" to={`/bids/${view.bid.id}/1`}>화면 1 자료 등록으로</Link>}
      />
    );
  }
  if (!has)
    return (
      <Empty
        next={DATA_SOURCE === 'sample' ? <>A단계(예시 데이터)에서는 새 입찰의 분석 결과를 만들지 않습니다. 백엔드 연결(C단계) 후 이 자리에 {label} 결과가 나타납니다.</> : <>화면 1에서 자료를 등록하고 제안을 시작하면 이 자리에 {label} 결과가 나타납니다.</>}
      />
    );
  return <>{children}</>;
}

/** G3 미선택 시 "추천안 기준 초안" 표시 (FE-07, FE-11) */
export function RecommendedBasisBanner({ view }: { view: BidView }) {
  const d = view.data;
  if (!d.strategies || d.selectedStrategyId) return null;
  const rec = d.strategies.find((s) => s.recommended);
  return (
    <Notice tone="warning" sym="◆">
      <strong>추천안 기준 초안</strong> — 전략(G3)이 선택되지 않아 추천안 「{rec?.name}」 기준으로 작성되었습니다.{' '}
      <Link to={`/bids/${view.bid.id}/3?tab=strategy`}>전략 선택하기</Link>
    </Notice>
  );
}

export function useTab(def: string): [string, (t: string) => string] {
  const [sp] = useSearchParams();
  const tab = sp.get('tab') ?? def;
  return [tab, (t) => `?tab=${t}`];
}

export default function BidWorkspace() {
  const { bidId, screen } = useParams();
  const r = useBid(bidId);
  const cards = useCards();
  const [sp, setSp] = useSearchParams();
  const panel = sp.get('panel');
  const setPanel = (p: string | null) => {
    const n = new URLSearchParams(sp);
    if (p) n.set('panel', p);
    else n.delete('panel');
    setSp(n);
  };
  const scr = Number(screen);
  if (![1, 2, 3, 4].includes(scr)) return <Navigate to={`/bids/${bidId}/1`} replace />;
  return (
    <Async r={r}>
      {(view) => {
        if (!view) return <ErrorState error={`입찰(${bidId})을 찾을 수 없습니다. 입찰 목록에서 다시 선택하세요.`} />;
        const sum = openSummary(view.bid, view.data, view.stages, cards);
        const S = SCREENS[scr - 1];
        return (
          <>
            <nav className="crumbs" aria-label="현재 위치">
              <Link to="/">입찰 목록</Link>
              <span className="sep">›</span>
              <span>{view.bid.name}</span>
              <span className="sep">›</span>
              <strong>화면 {S.no} {S.name}</strong>
              <SampleBadge />
            </nav>
            <div className="ws-head">
              <div className="grow">
                <h1>{view.bid.name}</h1>
                <div className="row muted">
                  <span>발주기관 {view.bid.client ?? '—'}</span>
                  <span>·</span>
                  <span>제출 마감 {view.bid.deadline ? fmt(view.bid.deadline) : '미입력'}</span>
                  <DeadlineTag deadline={view.bid.deadline} />
                  <span>·</span>
                  <span>실행 #{view.bid.runCount} · 초안 v{view.bid.draftVersion}</span>
                </div>
              </div>
              <div className="row">
                <button className="btn secondary" onClick={() => setPanel('checks')}>
                  확인 필요 <Tag tone={sum.openChecks.length ? 'warning' : 'success'} sym={sum.openChecks.length ? '?' : '✓'}>미해결 {sum.openChecks.length}건</Tag>
                </button>
                <button className="btn secondary" onClick={() => setPanel('decisions')}>
                  결정 기록 <Tag tone={sum.pendingGates.length ? 'tertiary' : 'neutral'} sym={sum.pendingGates.length ? '!' : '·'}>미결 {sum.pendingGates.length}</Tag>
                </button>
              </div>
            </div>
            <ProgressBar view={view} />
            <FailureNotice view={view} />
            <div className="screen-tabs" role="tablist" style={{ marginTop: 12 }}>
              {SCREENS.map((s) => (
                <NavLink key={s.no} to={`/bids/${view.bid.id}/${s.no}`} className={() => (s.no === scr ? 'active' : '')}>
                  화면 {s.no} {s.name}<span className="tab-sub">{s.sub}</span>
                </NavLink>
              ))}
            </div>
            {scr === 1 && <Screen1 view={view} />}
            {scr === 2 && <Screen2 view={view} />}
            {scr === 3 && <Screen3 view={view} />}
            {scr === 4 && <Screen4 view={view} />}
            {panel === 'checks' && <ChecksPanel view={view} onClose={() => setPanel(null)} />}
            {panel === 'decisions' && <DecisionsPanel view={view} onClose={() => setPanel(null)} />}
          </>
        );
      }}
    </Async>
  );
}
