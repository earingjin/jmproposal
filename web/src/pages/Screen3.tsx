import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { BidView } from '../data/api';
import { api, DATA_SOURCE, useCards } from '../data/api';
import { cardFlags, cardIndex, fmt } from '../data/derive';
import { latestDecision } from '../data/pipeline';
import type { Strategy, WinTheme } from '../types';
import { CardChip, Modal, Notice, Section, Tag, toast } from '../components/ui';
import { RecommendedBasisBanner, StageGate, useTab } from './BidWorkspace';
import { evalName, SubTabs } from './Screen2';
import { OutlineView, PagesView } from './Draft';

const TABS = [
  { key: 'strategy', label: '④ 전략 후보·G3' },
  { key: 'themes', label: '핵심 메시지' },
  { key: 'outline', label: '⑤ 목차·분량' },
  { key: 'pages', label: '⑤ 페이지 편집' },
];

/* ═════════ ④ 전략 후보·G3 (FE-07) ═════════ */
function SelectStrategyModal({ view, strategy, onClose }: { view: BidView; strategy: Strategy; onClose: () => void }) {
  const field = view.data.humanInputs.find((h) => h.field === '현장 경험')?.content ?? '';
  const client = view.data.humanInputs.find((h) => h.field === '발주기관 판단')?.content ?? '';
  const [reason, setReason] = useState('');
  const [fieldText, setFieldText] = useState(field);
  const [clientText, setClientText] = useState(client);
  const [tried, setTried] = useState(false);
  const save = () => {
    setTried(true);
    if (!reason.trim()) return;
    if (fieldText !== field) api.setHumanInput(view.bid.id, '현장 경험', fieldText);
    if (clientText !== client) api.setHumanInput(view.bid.id, '발주기관 판단', clientText);
    const extra = [fieldText && `현장 경험: ${fieldText}`, clientText && `발주기관 판단: ${clientText}`].filter(Boolean).join(' / ');
    api.selectStrategy(view.bid.id, strategy.id, extra ? `${reason.trim()} (${extra})` : reason.trim());
    onClose();
  };
  return (
    <Modal title={`G3 차별화 전략 — 「${strategy.name}」 선택`} onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>취소</button><button className="btn" onClick={save}>선택</button></>}>
      <div className={`field ${tried && !reason.trim() ? 'invalid' : ''}`}>
        <label>선택 이유 (필수)</label>
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        {tried && !reason.trim() && <span className="error-text">이유를 적어야 저장됩니다.</span>}
      </div>
      <div className="field"><label>현장 경험</label><textarea className="textarea" value={fieldText} onChange={(e) => setFieldText(e.target.value)} placeholder="화면 1의 현장 경험 칸과 같은 내용입니다" /></div>
      <div className="field"><label>발주기관에 대한 판단</label><textarea className="textarea" value={clientText} onChange={(e) => setClientText(e.target.value)} /></div>
    </Modal>
  );
}

function StrategyView({ view }: { view: BidView }) {
  const d = view.data;
  const items = d.rfp?.evalItems ?? [];
  const cards = cardIndex(useCards());
  const [picking, setPicking] = useState<Strategy | null>(null);
  const [rewritingAll, setRewritingAll] = useState(false);
  const strategies = d.strategies!;
  const chosen = d.selectedStrategyId;
  const g3 = latestDecision(d.decisions, 'G3');
  const affected = (d.pages ?? []).filter((p) => p.needsRewrite?.startsWith('전략 변경'));
  const row = (label: string, render: (s: Strategy) => ReactNode) => (
    <tr>
      <th style={{ width: 150, background: 'var(--n-50)', position: 'static', whiteSpace: 'normal' }}>{label}</th>
      {strategies.map((s) => <td key={s.id} style={chosen === s.id ? { background: 'var(--primary-50)' } : undefined}>{render(s)}</td>)}
    </tr>
  );
  return (
    <>
      <RecommendedBasisBanner view={view} />
      {d.humanInputs.length > 0 && (
        <Notice tone="neutral" sym="✎">
          사람의 입력 반영: {d.humanInputs.map((h) => `${h.field} — "${h.content}"`).join(' / ')} {DATA_SOURCE === 'sample' && <span className="small muted">(A단계: 표시만, 실제 반영은 백엔드 연결 후)</span>}
        </Notice>
      )}
      <div style={{ height: 12 }} />
      <div className="card card-body" style={{ borderColor: g3 ? 'var(--success)' : 'var(--tertiary)', borderWidth: 2, marginBottom: 16 }}>
        <div className="row">
          <h3>G3 차별화 전략</h3>
          {g3 ? <Tag tone="success" sym="✓">선택됨: {strategies.find((s) => s.id === chosen)?.name}</Tag> : <Tag tone="tertiary" sym="!">미선택 — 추천안 기준으로 진행 중</Tag>}
        </div>
        <p className="small muted" style={{ marginTop: 6 }}>선택을 권합니다. 선택하지 않으면 추천안을 기준으로 초안이 만들어지고, 화면과 출력물에 그 사실이 표시됩니다.</p>
        {g3 && <p className="small" style={{ marginTop: 6 }}>최근 결정: {g3.what} · 이유: {g3.why} · {g3.who} · {fmt(g3.at)}</p>}
      </div>
      {affected.length > 0 && (
        <Notice tone="warning" sym="↻">
          <strong>전략 변경으로 영향을 받는 페이지 {affected.length}개 — 다시 작성 필요</strong>
          <div className="row" style={{ marginTop: 6 }}>
            {affected.map((p) => <Link key={p.id} className="chip" to={`?tab=pages&page=${p.id}`}>{p.id}</Link>)}
          </div>
          <div className="small" style={{ marginTop: 4 }}>{affected[0].needsRewrite}. 목록에 없는 페이지는 그대로 유지됩니다.</div>
          {DATA_SOURCE === 'backend' && (
            <button className="btn sm" style={{ marginTop: 8 }} disabled={rewritingAll} onClick={async () => { setRewritingAll(true); try { const ids = await api.rewriteAffected(view.bid.id); toast(`${ids.length}개 페이지를 새 전략으로 다시 썼습니다 — 직전 판은 이력에 남아 있습니다`); } finally { setRewritingAll(false); } }}>
              {rewritingAll ? '다시 쓰는 중… (몇 분 걸릴 수 있습니다)' : `↻ 영향 페이지 ${affected.length}개 다시 쓰기`}
            </button>
          )}
        </Notice>
      )}
      <div style={{ height: 12 }} />
      <Section title="전략 후보 비교" sub={`${strategies.length}개 후보 · 같은 항목 순서로 나란히`} flush>
        <div className="table-wrap">
          <table className="table" style={{ tableLayout: 'fixed', minWidth: 900 }}>
            <thead>
              <tr>
                <th style={{ width: 150 }}>항목</th>
                {strategies.map((s) => (
                  <th key={s.id} style={{ whiteSpace: 'normal', background: chosen === s.id ? 'var(--primary-100)' : undefined }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 15, color: 'var(--n-900)' }}>{s.name}</span>
                      {s.recommended && <Tag tone="secondary" sym="★">추천안</Tag>}
                      {chosen === s.id && <Tag tone="primary" sym="✓">선택됨</Tag>}
                      {!chosen && d.draftBasisStrategyId === s.id && <Tag tone="tertiary" sym="◆">초안 기준</Tag>}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row('핵심 메시지', (s) => <strong>{s.message}</strong>)}
              {row('대응 고배점 항목', (s) => <div className="stack" style={{ gap: 4 }}>{s.targetEvalIds.map((id) => <span key={id}>{evalName(items, id)}</span>)}</div>)}
              {row('필요한 근거와 확보 상태', (s) => (
                <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }} className="stack">
                  {s.neededEvidence.map((n) => {
                    const f = n.cardId ? cardFlags([n.cardId], cards, d)[0] : null;
                    const secured = n.cardId ? f?.status === '확인됨' && !f.excluded : n.secured;
                    return (
                      <li key={n.text}>
                        {secured ? <Tag tone="success" sym="✓">확보</Tag> : <Tag tone="error" sym="✕">미확보</Tag>} {n.text}
                        {f && <div style={{ marginTop: 2 }}><CardChip id={f.id} status={f.status} excluded={f.excluded} affiliate={f.affiliate} /></div>}
                      </li>
                    );
                  })}
                </ul>
              ))}
              {row('예상 반론', (s) => <ul>{s.objections.map((o) => <li key={o}>{o}</li>)}</ul>)}
              {row('실행조건', (s) => <dl className="kv small" style={{ gridTemplateColumns: '40px 1fr' }}><dt>인력</dt><dd>{s.conditions.people}</dd><dt>예산</dt><dd>{s.conditions.budget}</dd><dt>협력</dt><dd>{s.conditions.partners}</dd></dl>)}
              {row('실패 시나리오', (s) => s.failure)}
              {row('차별화 검증 ① 기존 방식이 못 푼 문제를 푸는가', (s) => s.verification.q1)}
              {row('차별화 검증 ② 근거와 실행계획이 있는가', (s) => s.verification.q2)}
              {row('차별화 검증 ③ 인력·예산·기간 안에 가능한가', (s) => s.verification.q3)}
              {row('인접 영역 전환', (s) => (s.adjacentNotes.length ? <div className="stack">{s.adjacentNotes.map((n) => <div key={n}><Tag tone="neutral" sym="◐">직접 수행 아님</Tag> <span className="small">{n}</span></div>)}</div> : <span className="muted">없음</span>))}
              {row('추천 여부', (s) => (s.recommended ? <><Tag tone="secondary" sym="★">추천안</Tag><p className="small" style={{ marginTop: 4 }}>{s.recommendReason}</p></> : <span className="muted">—</span>))}
              {row('G3', (s) => (
                <button className={`btn sm ${chosen === s.id ? 'secondary' : ''}`} disabled={chosen === s.id} onClick={() => setPicking(s)}>
                  {chosen === s.id ? '선택됨' : chosen ? '이 후보로 바꾸기' : '이 후보 선택'}
                </button>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      {picking && <SelectStrategyModal view={view} strategy={picking} onClose={() => setPicking(null)} />}
    </>
  );
}

/* ═════════ 핵심 메시지 (FE-08) ═════════ */
export const themePages = (view: BidView, id: string) => (view.data.pages ?? []).filter((p) => p.themeIds.includes(id));

function ThemeCard({ view, t }: { view: BidView; t: WinTheme }) {
  const cards = cardIndex(useCards());
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState(t.problem);
  const [solution, setSolution] = useState(t.solution);
  const pages = themePages(view, t.id);
  const flags = cardFlags(t.evidenceCardIds, cards, view.data);
  const box = (label: string, body: ReactNode, tone: string) => (
    <div style={{ flex: 1, border: `1px solid ${tone}`, borderRadius: 8, padding: 12, background: '#fff' }}>
      <div className="small" style={{ fontWeight: 800, color: tone, marginBottom: 4 }}>{label}</div>
      {body}
    </div>
  );
  return (
    <div className="card card-body" style={{ marginBottom: 16 }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="mono">{t.id}</span>
        <Tag tone={pages.length ? 'success' : 'error'} sym={pages.length ? '✓' : '!'}>증명하는 페이지 {pages.length}개</Tag>
        {!editing && <button className="btn secondary sm" style={{ marginLeft: 'auto' }} onClick={() => { setProblem(t.problem); setSolution(t.solution); setEditing(true); }}>문구 고치기</button>}
      </div>
      {pages.length === 0 && <div style={{ marginBottom: 10 }}><Notice tone="error">이 메시지를 증명하는 페이지가 없습니다. 페이지 설계에서 이 메시지를 연결하거나 메시지를 빼세요.</Notice></div>}
      {editing ? (
        <div className="stack">
          <div className="field"><label>발주기관의 문제</label><textarea className="textarea" value={problem} onChange={(e) => setProblem(e.target.value)} /></div>
          <div className="field"><label>우리의 해법</label><textarea className="textarea" value={solution} onChange={(e) => setSolution(e.target.value)} /></div>
          <div className="row">
            <button className="btn sm" onClick={() => { api.updateTheme(view.bid.id, t.id, { problem, solution }); setEditing(false); }}>저장</button>
            <button className="btn secondary sm" onClick={() => setEditing(false)}>취소</button>
          </div>
        </div>
      ) : (
        <div className="row" style={{ alignItems: 'stretch', flexWrap: 'nowrap' }}>
          {box('① 발주기관의 문제', t.problem, 'var(--error-700)')}
          <span style={{ alignSelf: 'center', fontSize: 20, color: 'var(--n-300)' }}>→</span>
          {box('② 우리의 해법', t.solution, 'var(--primary)')}
          <span style={{ alignSelf: 'center', fontSize: 20, color: 'var(--n-300)' }}>→</span>
          {box('③ 증거', <div className="row">{flags.map((f) => <CardChip key={f.id} id={f.id} status={f.status} excluded={f.excluded} affiliate={f.affiliate} />)}{flags.some((f) => f.status !== '확인됨') && <Tag tone="warning" sym="?">미확인 증거 포함</Tag>}</div>, 'var(--success-700)')}
        </div>
      )}
      {pages.length > 0 && <p className="small muted" style={{ marginTop: 8 }}>증명 페이지: {pages.map((p) => p.id).join(', ')}</p>}
    </div>
  );
}

function ThemesView({ view }: { view: BidView }) {
  const d = view.data;
  const basis = d.strategies?.find((s) => s.id === d.draftBasisStrategyId);
  return (
    <>
      <RecommendedBasisBanner view={view} />
      {d.selectedStrategyId && d.selectedStrategyId !== d.draftBasisStrategyId && (
        <Notice tone="warning">핵심 메시지는 「{basis?.name}」 기준입니다. 선택한 전략에 맞춰 ④를 다시 실행해야 합니다(백엔드 연결 후).</Notice>
      )}
      <p className="muted" style={{ margin: '12px 0' }}>전략에 따른 핵심 메시지(Win Theme) {d.themes!.length}개. 모든 페이지와 발표 원고가 이 메시지를 반복·증명하도록 씁니다.</p>
      {d.themes!.map((t) => <ThemeCard key={t.id + t.problem + t.solution} view={view} t={t} />)}
    </>
  );
}

export default function Screen3({ view }: { view: BidView }) {
  const [tab] = useTab('strategy');
  const d = view.data;
  return (
    <>
      <SubTabs tabs={TABS} tab={tab} />
      {tab === 'strategy' && <StageGate view={view} stage={4} has={!!d.strategies}><StrategyView view={view} /></StageGate>}
      {tab === 'themes' && <StageGate view={view} stage={4} has={!!d.themes}><ThemesView view={view} /></StageGate>}
      {tab === 'outline' && <StageGate view={view} stage={5} has={!!d.outline}><OutlineView view={view} /></StageGate>}
      {tab === 'pages' && <StageGate view={view} stage={5} has={!!d.pages}><PagesView view={view} /></StageGate>}
    </>
  );
}
