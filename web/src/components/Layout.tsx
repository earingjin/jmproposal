import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { api, DATA_SOURCE, useSession } from '../data/api';
import { BrandMark, Icon, SampleBadge, ToastHost, Modal } from './ui';
import { CardDrawerHost } from './CardDetail';

export const WORKERS = ['제안 담당자', '사업책임자', '숙련자', '프로필 담당자'];

function ScenarioPanel({ onClose }: { onClose: () => void }) {
  const { scenario } = useSession();
  const [confirmReset, setConfirmReset] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ onClose, confirmReset });
  latest.current = { onClose, confirmReset };
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !latest.current.confirmReset) latest.current.onClose();
    };
    const t = setTimeout(() => document.addEventListener('mousedown', h));
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', h);
    };
  }, []);
  const rows: { key: keyof typeof scenario; label: string; desc: string }[] = [
    { key: 'empty', label: '예시 데이터 비우기', desc: '모든 목록·표를 빈 상태로 봅니다 (FE-00)' },
    { key: 'loadError', label: '불러오기 오류', desc: '데이터를 불러오지 못한 상태를 봅니다 (FE-00)' },
    { key: 'failStage4', label: '④ 실패 시나리오', desc: '다음 "제안 시작"에서 ④가 실패합니다 (FE-03)' },
    { key: 'overLimit', label: '분량 초과(42쪽)', desc: '초안에 4쪽을 더해 40쪽 제한을 넘깁니다 (FE-09)' },
  ];
  return (
    <div className="card scenario-panel" ref={ref}>
      <h3>예시 데이터 시나리오</h3>
      <p className="muted small" style={{ marginBottom: 8 }}>A단계 검수용 상태 전환입니다. 실제 백엔드에는 없는 기능입니다.</p>
      {rows.map((r) => (
        <label key={r.key} className="toggle-row">
          <input type="checkbox" checked={scenario[r.key]} onChange={(e) => api.setScenario({ [r.key]: e.target.checked })} />
          <span>
            <strong>{r.label}</strong> {scenario[r.key] && <span className="tag primary">켜짐</span>}
            <br />
            <span className="muted small">{r.desc}</span>
          </span>
        </label>
      ))}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn danger sm" onClick={() => setConfirmReset(true)}>예시 데이터 초기화</button>
      </div>
      {confirmReset && (
        <Modal
          title="예시 데이터를 초기화할까요?"
          onClose={() => setConfirmReset(false)}
          footer={
            <>
              <button className="btn secondary" onClick={() => setConfirmReset(false)}>취소</button>
              <button className="btn danger" onClick={() => { api.resetAll(); setConfirmReset(false); onClose(); }}>초기화</button>
            </>
          }
        >
          <p>새로 만든 입찰, 판단 기록, 페이지 수정, 프로필 변경이 모두 처음 상태로 돌아갑니다.</p>
        </Modal>
      )}
    </div>
  );
}

export default function Layout() {
  const { worker, scenario } = useSession();
  const [showScenario, setShowScenario] = useState(false);
  const loc = useLocation();
  const [sp] = useSearchParams();
  const anyScenario = scenario.empty || scenario.loadError || scenario.failStage4 || scenario.overLimit;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <>
      <header className="app-header">
        <NavLink to="/" className="brand">
          <BrandMark size={36} />
          <span className="brand-word">
            <strong>제이엠커리어</strong>
            <small>JM CAREER</small>
          </span>
          <span className="brand-divider" aria-hidden />
          <span className="brand-product">수주·제안 자동화</span>
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end className={({ isActive }) => (isActive || loc.pathname.startsWith('/bids') ? 'active' : '')}>
            <Icon name="briefcase" />입찰 목록
          </NavLink>
          <NavLink to="/profile"><Icon name="layers" />사업영역 프로필</NavLink>
        </nav>
        <div className="header-right" style={{ position: 'relative' }}>
          <SampleBadge />
          {DATA_SOURCE === 'sample' && (
            <button className="btn secondary sm" onMouseDown={(e) => e.stopPropagation()} onClick={() => setShowScenario((v) => !v)}>
              시나리오{anyScenario ? ' ●' : ''}
            </button>
          )}
          <label className="row small" style={{ gap: 6 }}>
            <span className="muted">작업자</span>
            <select className="select" style={{ width: 140, minHeight: 36, padding: '4px 8px' }} value={worker} onChange={(e) => api.setWorker(e.target.value)}>
              {WORKERS.map((w) => <option key={w}>{w}</option>)}
            </select>
          </label>
          {showScenario && <ScenarioPanel onClose={() => setShowScenario(false)} />}
        </div>
      </header>
      {DATA_SOURCE === 'sample' && (
        <div className="sample-banner">
          <SampleBadge />
          <span>
            A단계 화면 검토용 <strong>예시 데이터</strong>입니다. 수치는 2026 제안요청서·2026 운영제안서에서 옮긴 것이며 실제 분석 결과가 아닙니다.
            {anyScenario && <strong> · 시나리오 적용 중</strong>}
          </span>
        </div>
      )}
      <main className={loc.pathname.startsWith('/bids/') ? 'main wide' : 'main'}>
        <Outlet />
      </main>
      {sp.get('card') && <CardDrawerHost />}
      <ToastHost />
    </>
  );
}
