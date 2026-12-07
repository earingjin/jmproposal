import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BidView } from '../data/api';
import { api, DATA_SOURCE, useCards } from '../data/api';
import { fmt, GRADE_RATIO, GRADES, lossOf, openSummary, ruleChecks } from '../data/derive';
import { latestDecision } from '../data/pipeline';
import type { Commitment, Deliverable, Grade, Perspective, Weakness, WeaknessDecision } from '../types';
import { GATES } from '../types';
import { Modal, Notice, PageRef, ReasonModal, RuleTag, Section, Tag, toast } from '../components/ui';
import { RecommendedBasisBanner, StageGate, useTab } from './BidWorkspace';
import { GateBox, SubTabs } from './Screen2';

const TABS = [
  { key: 'rules', label: '⑥ 규칙 검사' },
  { key: 'eval', label: '⑥ 모의 평가·약점' },
  { key: 'g4', label: 'G4 가격·수행조건' },
  { key: 'outputs', label: '⑦ 산출물' },
  { key: 'present', label: '⑦ 발표 원고·Q&A' },
  { key: 'g5', label: 'G5 최종 제출 판단' },
];
const PERSPECTIVES: Perspective[] = ['평가위원', '경쟁사', '사업책임자'];
const pageHref = (bidId: string, pid: string) => `/bids/${bidId}/3?tab=pages&page=${pid}`;

/* ═════════ 규칙 검사 (FE-10) ═════════ */
function RulesView({ view }: { view: BidView }) {
  const cards = useCards();
  const rc = ruleChecks(view.data, cards) ?? [];
  const v = rc.filter((r) => r.verdict === '위반').length;
  return (
    <>
      <Notice tone="neutral" sym="⚙">규칙 검사는 AI 없이 정해진 규칙으로 계산합니다. 같은 초안이면 항상 같은 결과가 나옵니다. 기준값은 이 입찰의 RFP 분석서에서만 가져옵니다.</Notice>
      <div style={{ height: 12 }} />
      <Section title="규칙 검사 결과" sub={`${rc.length}개 항목 · 위반 ${v}건`} flush>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>항목</th><th>판정</th><th>기준값</th><th>기준값 출처</th><th>실제값</th><th>위치(페이지)</th></tr></thead>
            <tbody>
              {rc.map((r) => (
                <tr key={r.id} style={r.verdict === '위반' ? { background: 'var(--error-50)' } : undefined}>
                  <td className="nowrap"><strong>{r.item}</strong></td>
                  <td className="nowrap"><RuleTag v={r.verdict} /></td>
                  <td>{r.standard ?? <span className="missing">미추출</span>}</td>
                  <td className="small">{r.standardSource ? <span className="row" style={{ gap: 4 }}>{r.standardSource.label} {r.standardSource.page !== null && <PageRef page={r.standardSource.page} />}</span> : '—'}</td>
                  <td>{r.actual}</td>
                  <td><div className="row">{r.pageIds.length ? r.pageIds.map((p) => <Link key={p} className="chip" to={pageHref(view.bid.id, p)}>{p} →</Link>) : <span className="muted">—</span>}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

/* ═════════ 모의 평가·약점 (FE-10) ═════════ */
function WeaknessModal({ w, decision, onClose, onSave }: { w: Weakness; decision: WeaknessDecision; onClose: () => void; onSave: (reason: string, dir?: string) => void }) {
  const [reason, setReason] = useState('');
  const [dir, setDir] = useState(w.direction);
  const [tried, setTried] = useState(false);
  const bad = !reason.trim() || (decision === '수정' && !dir.trim());
  return (
    <Modal title={`${w.id} → ${decision}`} onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>취소</button><button className="btn" onClick={() => { setTried(true); if (!bad) onSave(reason.trim(), decision === '수정' ? dir.trim() : undefined); }}>저장</button></>}>
      <p><strong>{w.text}</strong></p>
      {decision === '수정' && <div className="field"><label>고친 수정 방향</label><textarea className="textarea" value={dir} onChange={(e) => setDir(e.target.value)} /></div>}
      <div className={`field ${tried && !reason.trim() ? 'invalid' : ''}`}>
        <label>이유 (필수)</label>
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        {tried && !reason.trim() && <span className="error-text">이유를 적어야 저장됩니다.</span>}
      </div>
    </Modal>
  );
}

const gradeDiff = (a?: Grade, b?: Grade) => (a && b ? GRADES.indexOf(a) - GRADES.indexOf(b) : 0);

function EvalView({ view }: { view: BidView }) {
  const d = view.data;
  const items = d.rfp?.evalItems ?? [];
  const [persp, setPersp] = useState<Perspective>('평가위원');
  const [pending, setPending] = useState<{ w: Weakness; decision: WeaknessDecision } | null>(null);
  const evals = d.mockEval ?? [];
  const rounds = [...new Set(evals.map((r) => r.round))].sort();
  const last = rounds[rounds.length - 1];
  const scored = items.filter((e) => e.kind === '비계량' && !items.some((c) => c.parentId === e.id));
  const grade = (round: number, eid: string) => evals.find((r) => r.round === round && r.perspective === persp && r.evalId === eid);
  const ws = d.weaknesses.filter((w) => w.perspective === persp).sort((a, b) => lossOf(b, items) - lossOf(a, items));
  const toApply = d.weaknesses.filter((w) => (w.decision === '채택' || w.decision === '수정') && !w.appliedInRound);
  return (
    <>
      <Notice tone="warning" sym="ⓘ"><strong>내부 지표 — 실제 점수 예측 아님.</strong> 모의 평가는 수정 우선순위를 정하는 내부 지표이며, 실제 평가 점수나 수주 가능성의 예측이 아닙니다.</Notice>
      <div className="row" style={{ margin: '12px 0' }}>
        <span className="muted">관점</span>
        {PERSPECTIVES.map((p) => <button key={p} className={`btn sm ${persp === p ? '' : 'secondary'}`} onClick={() => setPersp(p)}>{p}</button>)}
        <span className="small muted" style={{ marginLeft: 'auto' }}>독립 검수자는 초안·RFP 분석서·근거 목록만 받습니다 · 회차 {rounds.join(', ')}</span>
      </div>
      <Section title={`모의 평가 — ${persp} 관점`} sub="RFP 평가표 그대로(비계량). 계량·가격 항목은 모의 평가 대상이 아닙니다" flush>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>평가항목</th><th className="num">배점</th>{rounds.map((r) => <th key={r}>{r}회차 등급</th>)}{rounds.length > 1 && <th>변화</th>}<th>이유 ({last}회차)</th></tr>
            </thead>
            <tbody>
              {scored.map((e) => {
                const g1 = grade(rounds[0], e.id);
                const gl = grade(last, e.id);
                const diff = gradeDiff(g1?.grade, gl?.grade);
                return (
                  <tr key={e.id}>
                    <td><strong>{e.name}</strong></td>
                    <td className="num">{e.points}</td>
                    {rounds.map((r) => { const g = grade(r, e.id); return <td key={r}><Tag tone={g && GRADE_RATIO[g.grade] >= 0.9 ? 'success' : g && GRADE_RATIO[g.grade] >= 0.8 ? 'warning' : 'error'}>{g?.grade ?? '—'}</Tag></td>; })}
                    {rounds.length > 1 && <td className="nowrap">{diff > 0 ? <Tag tone="success" sym="▲">{diff}단계 상승</Tag> : diff < 0 ? <Tag tone="error" sym="▼">하락</Tag> : <Tag tone="neutral" sym="=">변화 없음</Tag>}</td>}
                    <td className="small">{gl?.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      <Section
        title={`약점 목록 — ${persp} 관점`}
        sub="점수 손실이 큰 순서 · 손실 추정 = 해당 항목 배점 × 예상 손실 비율"
        actions={<button className="btn" disabled={!toApply.length} onClick={async () => { const r = await api.reevaluate(view.bid.id); toast(`반영 후 재평가 완료 — ${r}회차 결과가 생겼습니다`); }}>↻ 반영 후 재평가 {toApply.length ? `(${toApply.length}건 반영)` : ''}</button>}
        flush
      >
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th className="num">손실 추정</th><th>약점</th><th>평가항목</th><th>페이지</th><th>수정 방향</th><th>판단</th></tr></thead>
            <tbody>
              {ws.map((w) => {
                const e = items.find((x) => x.id === w.evalId);
                return (
                  <tr key={w.id} style={w.decision === '기각' ? { opacity: 0.6 } : undefined}>
                    <td className="num"><strong>{lossOf(w, items).toFixed(2)}점</strong><div className="small muted">배점 {e?.points} × {Math.round(w.lossRate * 100)}%</div></td>
                    <td><span className="mono muted">{w.id}</span> {w.text}</td>
                    <td className="nowrap">{e?.name}</td>
                    <td><div className="row">{w.pageIds.length ? w.pageIds.map((p) => <Link key={p} className="chip" to={pageHref(view.bid.id, p)}>{p}</Link>) : <span className="muted small">해당 페이지 없음</span>}</div></td>
                    <td className="small">{w.modifiedDirection ?? w.direction}</td>
                    <td style={{ minWidth: 200 }}>
                      {w.decision ? (
                        <div className="stack" style={{ gap: 4 }}>
                          <div className="row" style={{ gap: 4 }}>
                            <Tag tone={w.decision === '기각' ? 'neutral' : 'success'} sym={w.decision === '기각' ? '✕' : '✓'}>{w.decision}</Tag>
                            {w.appliedInRound ? <Tag tone="primary">{w.appliedInRound}회차 반영됨</Tag> : w.decision !== '기각' && <Tag tone="tertiary">반영 대기</Tag>}
                            {w.decision === '기각' && <Tag tone="neutral">반영 대상 아님</Tag>}
                          </div>
                          <span className="small">이유: {w.reason}</span>
                          <span className="small muted">{w.decidedBy} · {fmt(w.decidedAt)}</span>
                        </div>
                      ) : (
                        <div className="row" style={{ gap: 4 }}>
                          {(['채택', '수정', '기각'] as const).map((x) => <button key={x} className={`btn sm ${x === '기각' ? 'danger' : x === '채택' ? '' : 'secondary'}`} onClick={() => setPending({ w, decision: x })}>{x}</button>)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      {pending && <WeaknessModal w={pending.w} decision={pending.decision} onClose={() => setPending(null)} onSave={(reason, dir) => { api.decideWeakness(view.bid.id, pending.w.id, pending.decision, reason, dir); setPending(null); }} />}
    </>
  );
}

/* ═════════ G4 (FE-10) ═════════ */
function G4View({ view }: { view: BidView }) {
  const d = view.data;
  const cms = d.commitments ?? [];
  const checkOf = (c: Commitment) => d.checks.find((x) => x.id === c.checkId);
  return (
    <>
      <GateBox view={view} gate="G4" title="가격·수행조건" options={['확정', '일부 확정', '미확정']} help="인력·예산·목표 수치 등 약속의 실행 가능성을 판단합니다. 검산은 규칙으로 계산했습니다. 판단하지 않아도 진행은 멈추지 않고, 미확정 수치는 확인 필요로 표시됩니다." />
      <div style={{ height: 16 }} />
      <Section title="약속 목록과 검산" flush>
        <table className="table">
          <thead><tr><th>항목</th><th>값</th><th>검산</th><th>결과</th><th>상태</th><th>확인 필요</th></tr></thead>
          <tbody>
            {cms.map((c) => {
              const ck = checkOf(c);
              const needsCheck = c.status !== '확정' && ck && ck.status === '미해결';
              return (
                <tr key={c.id}>
                  <td><strong>{c.item}</strong></td>
                  <td className="nowrap">{c.value}</td>
                  <td className="small">{c.check}</td>
                  <td>{c.checkOk === null ? <Tag tone="warning" sym="∅">검산 불가</Tag> : c.checkOk ? <Tag tone="success" sym="✓">맞음</Tag> : <Tag tone="error" sym="✕">틀림</Tag>}</td>
                  <td>
                    <select className="select" style={{ width: 110 }} value={c.status ?? ''} onChange={(e) => api.setCommitmentStatus(view.bid.id, c.id, (e.target.value || null) as Commitment['status'])} aria-label={`${c.item} 상태`}>
                      <option value="">판단 전</option><option>확정</option><option>수정</option><option>미확정</option>
                    </select>
                  </td>
                  <td>{needsCheck ? <Tag tone="warning" sym="?">확인 필요 {ck!.id}</Tag> : ck ? <span className="small muted">{ck.id} {ck.status}</span> : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
    </>
  );
}

/* ═════════ 산출물 (FE-11) ═════════ */
function useFlags(view: BidView) {
  const cards = useCards();
  const sum = openSummary(view.bid, view.data, view.stages, cards);
  const candidate = sum.openChecks.length + sum.pendingGates.length + sum.violations.length > 0;
  const flags: Deliverable['flags'] = [...(candidate ? (['후보본'] as const) : []), ...(!view.data.selectedStrategyId ? (['추천안 기준'] as const) : [])];
  return { sum, flags, cards };
}

function CandidateBanner({ view }: { view: BidView }) {
  const { sum } = useFlags(view);
  if (!sum.openChecks.length && !sum.pendingGates.length && !sum.violations.length) return <Notice tone="success">미결 판단·미해결 확인 필요·규칙 위반이 없습니다.</Notice>;
  return (
    <Notice tone="error" sym="⚑">
      <strong style={{ fontSize: 16 }}>후보본 — 미해결 {sum.openChecks.length}건</strong>
      <div className="row" style={{ marginTop: 6 }}>
        <Tag tone="warning" sym="?">확인 필요 미해결 {sum.openChecks.length}건</Tag>
        <Tag tone="tertiary" sym="!">미결 판단 {sum.pendingGates.length}건 {sum.pendingGates.join(' ')}</Tag>
        <Tag tone="error" sym="✕">규칙 위반 {sum.violations.length}건</Tag>
      </div>
    </Notice>
  );
}

function OutputsView({ view }: { view: BidView }) {
  const d = view.data;
  const { flags, cards } = useFlags(view);
  const rc = ruleChecks(d, cards) ?? [];
  const conds = (d.rfp?.conditions ?? []).filter((c) => c.group === '제출 조건');
  const ruleOf = (cid: string) => rc.find((r) => (cid === 'C-LEN' ? r.id === 'RC-LEN' : cid === 'C-MASK' ? r.id === 'RC-MASK' : false));
  return (
    <>
      <RecommendedBasisBanner view={view} />
      <div style={{ height: 8 }} />
      <CandidateBanner view={view} />
      <div style={{ height: 16 }} />
      <Section title="산출물" sub={DATA_SOURCE === 'sample' ? 'A단계: 내려받기는 예시 파일(Word에서 열리는 .doc, Excel에서 열리는 .csv, .txt)입니다' : '내려받기는 서버가 만든 파일(DOCX·PPTX·CSV)입니다. 발주기관 제출은 사람이 합니다'} actions={<button className="btn secondary sm" onClick={() => { api.regenerateDeliverables(view.bid.id, flags); toast('현재 초안 기준으로 다시 출력했습니다'); }}>↻ 현재 초안으로 다시 출력</button>} flush>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>종류</th><th>파일</th><th>생성 시각</th><th>기준 판</th><th>표시</th><th>상태</th><th></th></tr></thead>
            <tbody>
              {(d.deliverables ?? []).map((x) => {
                const stale = x.baseVersion !== view.bid.draftVersion;
                return (
                  <tr key={x.kind}>
                    <td><strong>{x.kind}</strong></td>
                    <td className="small">{x.files.join(', ')}</td>
                    <td className="nowrap">{fmt(x.createdAt)}</td>
                    <td className="nowrap">초안 v{x.baseVersion}</td>
                    <td><div className="row" style={{ gap: 4 }}>{flags.includes('후보본') && <Tag tone="error" sym="⚑">후보본</Tag>}{flags.includes('추천안 기준') && <Tag tone="tertiary" sym="◆">추천안 기준 초안</Tag>}{!flags.length && <span className="muted">—</span>}</div></td>
                    <td>{stale ? <Tag tone="warning" sym="↻">초안이 바뀜 — 다시 출력 필요 (현재 v{view.bid.draftVersion})</Tag> : <Tag tone="success" sym="✓">최신</Tag>}</td>
                    <td><button className="btn secondary sm" onClick={() => void api.downloadDeliverable(view.bid.id, { ...x, flags })}>내려받기</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="제출 조건 최종 점검표" flush>
        <table className="table">
          <thead><tr><th>조건</th><th>기준</th><th>원문</th><th>점검</th></tr></thead>
          <tbody>
            {conds.map((c) => {
              const r = ruleOf(c.id);
              return (
                <tr key={c.id}>
                  <td><strong>{c.item}</strong></td><td>{c.value ?? <span className="missing">미추출</span>}</td><td><PageRef page={c.page} quote={c.quote} /></td>
                  <td>{r ? <><RuleTag v={r.verdict} /> <span className="small">{r.actual}</span></> : <Tag tone="neutral" sym="☐">사람이 확인</Tag>}</td>
                </tr>
              );
            })}
            {rc.filter((r) => !['RC-LEN', 'RC-MASK'].includes(r.id)).map((r) => (
              <tr key={r.id}><td><strong>{r.item}</strong></td><td>{r.standard ?? <span className="missing">미추출</span>}</td><td>{r.standardSource?.page ? <PageRef page={r.standardSource.page} /> : '—'}</td><td><RuleTag v={r.verdict} /> <span className="small">{r.actual}</span></td></tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Notice tone="neutral" sym="✋">이 솔루션은 발주기관에 제출하거나 전송하지 않습니다. 최종 제출·가격 투찰·사내 결재는 사람이 직접 합니다.</Notice>
    </>
  );
}

/* ═════════ 발표 원고 (FE-11) ═════════ */
function PresentView({ view }: { view: BidView }) {
  const d = view.data;
  const p = d.presentation!;
  const total = p.sections.reduce((a, s) => a + s.minutes, 0);
  const limit = d.rfp?.conditions.find((c) => c.id === 'C-PT-TIME');
  return (
    <>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="stat"><div className="stat-label">원고 합계</div><div className="stat-value">{total}분</div></div>
        <div className="stat"><div className="stat-label">발표 제한 시간</div><div className="stat-value">{limit?.value ?? <span className="missing">미추출</span>}</div></div>
        <div className="stat"><div className="stat-label">원고 안의 핵심 메시지</div><div className="stat-value" style={{ fontSize: 15 }}>{(d.themes ?? []).map((t) => { const n = p.sections.filter((s) => s.themeIds.includes(t.id)).length; return <span key={t.id} style={{ marginRight: 8 }}><Tag tone={n ? 'success' : 'error'} sym={n ? '✓' : '✕'}>{t.id} {n}구간</Tag></span>; })}</div></div>
      </div>
      <Section title="발표 원고" sub="PM(센터장)이 직접 발표(RFP p.9)" flush>
        <table className="table">
          <thead><tr><th>#</th><th>구간</th><th className="num">시간</th><th>원고</th><th>핵심 메시지</th></tr></thead>
          <tbody>
            {p.sections.map((s, i) => <tr key={s.title}><td>{i + 1}</td><td><strong>{s.title}</strong></td><td className="num">{s.minutes}분</td><td>{s.script}</td><td>{s.themeIds.join(', ') || '—'}</td></tr>)}
            <tr className="total"><td></td><td>합계</td><td className="num">{total}분</td><td colSpan={2}>제한 시간 {limit?.value ?? '미추출 — 입찰공고문·평가 안내 확인'}</td></tr>
          </tbody>
        </table>
      </Section>
      <Section title="예상 질문과 답변">
        <div className="stack">{p.qna.map((q) => <div key={q.q} className="fact"><strong>Q. {q.q}</strong><p style={{ marginTop: 4 }}>A. {q.a}</p></div>)}</div>
      </Section>
    </>
  );
}

/* ═════════ G5 (FE-11) ═════════ */
function G5View({ view }: { view: BidView }) {
  const { sum } = useFlags(view);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const cur = latestDecision(view.data.decisions, 'G5');
  const issues = [
    ...sum.pendingGates.filter((g) => g !== 'G5').map((g) => `미결 판단 ${g} ${GATES.find((x) => x.gate === g)?.name}`),
    ...sum.openChecks.map((c) => `확인 필요 ${c.id} ${c.content}`),
    ...sum.violations.map((r) => `규칙 위반 ${r.item}: ${r.actual}`),
  ];
  return (
    <>
      <Notice tone="warning" sym="✋"><strong>G5 최종 제출은 반드시 사람이 판단합니다.</strong> 이 화면은 판단을 기록만 하며, 발주기관에 제출·전송하는 기능은 없습니다.</Notice>
      <div style={{ height: 12 }} />
      <div className="card card-body" style={{ borderColor: cur ? 'var(--success)' : 'var(--tertiary)', borderWidth: 2 }}>
        <div className="row">
          <h3>G5 최종 제출 판단</h3>
          {cur ? <Tag tone="success" sym="✓">기록됨: {cur.what}</Tag> : <Tag tone="tertiary" sym="!">미결</Tag>}
          <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setOpen(true)}>G5 판단 기록</button>
        </div>
        {cur && <p className="small" style={{ marginTop: 6 }}>이유: {cur.why} · {cur.who} · {fmt(cur.at)} · 그 시점 미해결 {cur.openIssues?.length ?? 0}건 (<button className="linkbtn" onClick={() => nav('?tab=g5&panel=decisions')}>결정 기록에서 보기</button>)</p>}
      </div>
      <Section title={`지금 남아 있는 미해결 문제 ${issues.length}건`} sub="G5를 기록하면 이 목록이 함께 남습니다">
        {issues.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{issues.map((i) => <li key={i}>{i}</li>)}</ul> : <p className="muted">없습니다.</p>}
      </Section>
      {open && (
        <ReasonModal
          title="G5 최종 제출 판단"
          description={<Notice tone="neutral">기록 시점의 미해결 문제 {issues.length}건이 함께 저장됩니다.</Notice>}
          options={['제출 승인(사람이 직접 제출)', '보류', '제출 안 함']}
          onClose={() => setOpen(false)}
          onSave={(c, r) => { api.decide(view.bid.id, 'G5', c, r, issues); setOpen(false); }}
        />
      )}
    </>
  );
}

export default function Screen4({ view }: { view: BidView }) {
  const [tab] = useTab('rules');
  const d = view.data;
  return (
    <>
      <SubTabs tabs={TABS} tab={tab} />
      {(tab === 'rules' || tab === 'eval' || tab === 'g4') && <div style={{ marginBottom: 12 }}><RecommendedBasisBanner view={view} /></div>}
      {tab === 'rules' && <StageGate view={view} stage={6} has={!!d.pages && !!d.rfp}><RulesView view={view} /></StageGate>}
      {tab === 'eval' && <StageGate view={view} stage={6} has={!!d.mockEval}><EvalView view={view} /></StageGate>}
      {tab === 'g4' && <StageGate view={view} stage={6} has={!!d.commitments}><G4View view={view} /></StageGate>}
      {tab === 'outputs' && <StageGate view={view} stage={7} has={!!d.deliverables}><OutputsView view={view} /></StageGate>}
      {tab === 'present' && <StageGate view={view} stage={7} has={!!d.presentation}><PresentView view={view} /></StageGate>}
      {tab === 'g5' && <StageGate view={view} stage={7} has={!!d.deliverables}><G5View view={view} /></StageGate>}
    </>
  );
}
