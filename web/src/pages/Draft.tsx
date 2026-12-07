import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { BidView } from '../data/api';
import { api, DATA_SOURCE, useCards, useRewriting } from '../data/api';
import { cardFlags, cardIndex, fmt, missingLinks, pageEvidenceIssues, pageStatus, paragraphMark, unlinkedRequirements } from '../data/derive';
import type { DraftPage, PageVisual, Paragraph } from '../types';
import { CardChip, Notice, PageStatusTag, Section, Tag, toast } from '../components/ui';
import { RecommendedBasisBanner } from './BidWorkspace';

/** 페이지 시각 자료 미리보기 — 출력(DOCX·PPTX)에서는 유형별 도식으로 그린다. 고치려면 수정 지시로 다시 쓴다 */
function VisualView({ v }: { v: PageVisual }) {
  const flow = v.layout === '로드맵' || v.layout === '절차';
  return (
    <div style={{ margin: 'var(--sp-2) var(--sp-5) var(--sp-4)', padding: 'var(--sp-4)', border: '1px solid var(--primary-100)', borderRadius: 'var(--r-md)', background: 'var(--primary-50)' }}>
      <div className="row" style={{ marginBottom: 'var(--sp-2)' }}>
        <Tag tone="info" sym="▦">{v.layout}</Tag>
        <strong>{v.title}</strong>
        {v.planned && <Tag tone="warning" sym="?">미확인 근거 — 계획으로 표시</Tag>}
      </div>
      {v.table ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>{v.table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{v.table.rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{ci === 0 ? <strong>{c}</strong> : c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <ol style={{ margin: 0, paddingLeft: 20, listStyle: flow || v.layout === '조직도' ? 'decimal' : 'disc' }}>
          {v.items.map((it, i) => (
            <li key={i} style={{ margin: '4px 0' }}>
              <strong>{it.label}</strong>{flow ? ' → ' : ' — '}{it.detail}
              {v.layout === '조직도' && i === 0 && <span className="muted small"> (총괄)</span>}
            </li>
          ))}
        </ol>
      )}
      <p className="muted small" style={{ margin: '8px 0 0' }}>출력물(DOCX·PPTX)에서는 {v.layout} 도식으로 그립니다. 고치려면 아래 "부분 수정 지시"를 쓰세요.</p>
    </div>
  );
}

const pageLink = (pid: string) => `?tab=pages&page=${pid}`;

/* ═════════ 목차·분량 (FE-09) ═════════ */
export function OutlineView({ view }: { view: BidView }) {
  const d = view.data;
  const nav = useNavigate();
  const items = d.rfp?.evalItems ?? [];
  const pages = d.pages ?? [];
  const limit = d.rfp?.conditions.find((c) => c.id === 'C-LEN');
  const max = limit?.numeric ?? null;
  const target = max ? Math.floor(max * 0.95) : null;
  const total = pages.length;
  const over = max !== null && total > max;
  const nonQuant = items.filter((e) => e.kind === '비계량' && !items.some((c) => c.parentId === e.id));
  const ptsSum = nonQuant.reduce((a, e) => a + e.points, 0);
  const unlinked = unlinkedRequirements(d);
  const [reqPick, setReqPick] = useState(d.rfp?.requirements[0]?.id ?? '');
  const reqPages = pages.filter((p) => p.reqIds.includes(reqPick));
  return (
    <>
      <RecommendedBasisBanner view={view} />
      <div className="grid g4" style={{ margin: '12px 0 16px' }}>
        <div className="stat"><div className="stat-label">총 쪽수</div><div className="stat-value" style={{ color: over ? 'var(--error-700)' : undefined }}>{total}쪽</div></div>
        <div className="stat"><div className="stat-label">분량 제한 (RFP p.{limit?.page ?? '?'})</div><div className="stat-value">{max !== null ? `${max}쪽` : <span className="missing">미추출</span>}</div></div>
        <div className="stat"><div className="stat-label">목표 (제한의 약 95%)</div><div className="stat-value">{target ?? '—'}쪽</div></div>
        <div className="stat"><div className="stat-label">판정</div><div className="stat-value">{over ? <Tag tone="error" sym="✕">제한 초과</Tag> : <Tag tone="success" sym="✓">제한 이내</Tag>}</div></div>
      </div>
      {over && <Notice tone="error"><strong>분량 초과 경고: {total}쪽 &gt; 제한 {max}쪽.</strong> RFP 기준 40페이지를 넘으면 감점(-0.5점)입니다. {total - max!}쪽을 줄이세요.</Notice>}
      <div style={{ height: 12 }} />
      <Section title="목차·분량 설계" sub="평가항목 배점에 비례해 쪽수를 배분합니다" flush>
        <table className="table">
          <thead><tr><th>평가항목</th><th className="num">배점</th><th className="num">배점 비중</th><th className="num">배정 쪽수</th><th style={{ width: '22%' }}>쪽수 비중</th><th>페이지</th></tr></thead>
          <tbody>
            <tr><td><strong>평가항목 조견표</strong> <span className="muted small">(맨 앞)</span></td><td className="num">—</td><td className="num">—</td><td className="num">1</td><td></td><td><Link className="chip" to={pageLink('P01')}>P01</Link></td></tr>
            {(d.outline ?? []).map((o) => {
              const e = items.find((x) => x.id === o.evalId);
              const actual = pages.filter((p) => p.evalId === o.evalId);
              return (
                <tr key={o.evalId}>
                  <td><strong>{e?.name}</strong></td>
                  <td className="num">{e?.points}</td>
                  <td className="num">{e && ptsSum ? Math.round((e.points / ptsSum) * 100) : 0}%</td>
                  <td className="num"><strong>{actual.length}</strong>{actual.length !== o.pages && <span className="small muted"> (설계 {o.pages})</span>}</td>
                  <td><div className="row" style={{ flexWrap: 'nowrap' }}><div className="bar-h grow"><span style={{ width: `${(actual.length / Math.max(total, 1)) * 100}%` }} /></div><span className="small">{Math.round((actual.length / Math.max(total, 1)) * 100)}%</span></div></td>
                  <td className="small">{actual[0]?.id}–{actual[actual.length - 1]?.id}</td>
                </tr>
              );
            })}
            <tr className="total"><td>합계</td><td className="num">{ptsSum}</td><td className="num">100%</td><td className="num">{total}</td><td colSpan={2}>제한 {max ?? '미추출'}쪽 · 목표 {target ?? '—'}쪽</td></tr>
          </tbody>
        </table>
      </Section>
      <div className="grid g2">
        <Section title="평가항목 조견표" sub="평가항목을 누르면 대응 페이지로 이동합니다" flush>
          <table className="table">
            <thead><tr><th>평가항목</th><th>대응 페이지</th></tr></thead>
            <tbody>
              {(d.outline ?? []).map((o) => {
                const e = items.find((x) => x.id === o.evalId);
                const ps = pages.filter((p) => p.evalId === o.evalId);
                return (
                  <tr key={o.evalId} className="clickable" onClick={() => nav(`?tab=pages&eval=${o.evalId}&page=${ps[0]?.id ?? ''}`)}>
                    <td><button className="linkbtn">{e?.name}({e?.points})</button></td>
                    <td className="small">{ps.map((p) => p.id).join(', ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
        <Section title="요구사항 → 대응 페이지" flush>
          <div style={{ padding: '12px 24px' }} className="row">
            <select className="select" style={{ maxWidth: 420 }} value={reqPick} onChange={(e) => setReqPick(e.target.value)} aria-label="요구 ID 선택">
              {d.rfp?.requirements.map((r) => <option key={r.id} value={r.id}>{r.id} {r.text.slice(0, 30)}</option>)}
            </select>
            {reqPages.length ? reqPages.map((p) => <Link key={p.id} className="chip" to={pageLink(p.id)}>{p.id}</Link>) : <Tag tone="error" sym="✕">누락</Tag>}
          </div>
          <div style={{ padding: '0 24px 16px' }}>
            <h4 style={{ marginBottom: 6 }}>누락 — 어느 페이지에도 연결되지 않은 요구 {unlinked.length}건</h4>
            {unlinked.length ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>{unlinked.map((r) => <li key={r.id}><Tag tone="error" sym="✕">누락</Tag> <span className="mono">{r.id}</span> {r.text} <span className="small muted">({r.type})</span></li>)}</ul>
            ) : <p className="muted">누락된 요구가 없습니다.</p>}
          </div>
        </Section>
      </div>
    </>
  );
}

/* ═════════ 페이지 편집 (FE-09) ═════════ */
function Mark({ p, view }: { p: Paragraph; view: BidView }) {
  const cards = cardIndex(useCards());
  const m = paragraphMark(p, cards, view.data);
  const [sp, setSp] = useSearchParams();
  if (!m) return null;
  const openChecks = () => { const n = new URLSearchParams(sp); n.set('panel', 'checks'); setSp(n); };
  const label = { banned: '✕ 사용 금지 근거', excluded: '⊘ G2 제외 근거', unverified: '? 미확인 근거 — 계획 문체', rewritable: '↻ 근거 확인됨 — 다시 쓰기 가능' }[m.kind];
  const tone = m.kind === 'rewritable' ? 'success' : m.kind === 'unverified' ? 'warning' : 'error';
  return (
    <div className="para-gutter">
      <Tag tone={tone}>{label}</Tag>
      {m.cardIds.length > 0 && <span>{m.cardIds.join(', ')}</span>}
      {m.checkIds.length > 0 && <button className="linkbtn small" onClick={openChecks}>목록 {m.checkIds.join(', ')} 보기</button>}
    </div>
  );
}

function ScoreSheet({ view }: { view: BidView }) {
  const items = view.data.rfp?.evalItems ?? [];
  return (
    <table className="table">
      <thead><tr><th>평가항목</th><th className="num">배점</th><th>대응 페이지</th></tr></thead>
      <tbody>
        {(view.data.outline ?? []).map((o) => {
          const e = items.find((x) => x.id === o.evalId);
          return <tr key={o.evalId}><td>{e?.name}</td><td className="num">{e?.points}</td><td>{(view.data.pages ?? []).filter((p) => p.evalId === o.evalId).map((p) => p.id).join(', ')}</td></tr>;
        })}
      </tbody>
    </table>
  );
}

function PageEditor({ view, page }: { view: BidView; page: DraftPage }) {
  const d = view.data;
  const cards = cardIndex(useCards());
  const items = d.rfp?.evalItems ?? [];
  const rewriting = useRewriting(view.bid.id, page.id);
  const [editing, setEditing] = useState(false);
  const [headline, setHeadline] = useState(page.headline);
  const [body, setBody] = useState<Paragraph[]>(page.body);
  const [showPrev, setShowPrev] = useState(false);
  const [instruction, setInstruction] = useState('');
  useEffect(() => { setEditing(false); setShowPrev(false); setHeadline(page.headline); setBody(page.body); }, [page.id, page.version, page.headline, page.body]);
  const status = pageStatus(page);
  const missing = missingLinks(page);
  const issues = pageEvidenceIssues(page, cards, d);
  const notes = d.notes.filter((n) => n.pageId === page.id);
  const prev = page.history[page.history.length - 1];
  const ev = items.find((e) => e.id === page.evalId);
  const save = () => {
    api.savePage(view.bid.id, page.id, { headline, body: body.filter((b) => b.text.trim()) }, '직접 수정');
    setEditing(false);
    toast(`${page.id} 저장됨 (판 ${page.version + 1})`);
  };
  return (
    <div className="stack-lg">
      <div className="card card-body">
        <div className="row">
          <h2 className="mono" style={{ fontFamily: 'inherit' }}>{page.id}</h2>
          <PageStatusTag s={status} />
          <Tag tone="neutral">판 {page.version}</Tag>
          <span className="small muted">수정 {fmt(page.updatedAt)}</span>
        </div>
        {missing.length > 0 && <div style={{ marginTop: 8 }}><Notice tone="error"><strong>작성 불가 — 연결 누락:</strong> {missing.join(', ')}이(가) 비어 있어 이 페이지는 쓰지 않습니다. 페이지 설계에서 연결을 채우세요.</Notice></div>}
        {page.needsRewrite && <div style={{ marginTop: 8 }}><Notice tone="warning" sym="↻"><strong>다시 작성 필요</strong> — {page.needsRewrite}</Notice></div>}
        {(issues.banned.length > 0 || issues.excluded.length > 0) && (
          <div style={{ marginTop: 8 }}><Notice tone="error">이 페이지가 기대는 근거에 문제가 있습니다: {issues.banned.length > 0 && `사용 금지 ${issues.banned.join(', ')}`} {issues.excluded.length > 0 && `G2 제외 ${issues.excluded.join(', ')}`}</Notice></div>
        )}
        <dl className="kv small" style={{ marginTop: 12, gridTemplateColumns: '110px 1fr' }}>
          <dt>평가항목</dt><dd>{ev ? `${ev.name}(${ev.points})` : page.kind === '조견표' ? '전체' : <Tag tone="error">없음</Tag>}</dd>
          <dt>요구 ID</dt><dd>{page.reqIds.length ? page.reqIds.map((r) => <span key={r} title={d.rfp?.requirements.find((x) => x.id === r)?.text} className="chip" style={{ marginRight: 4 }}>{r}</span>) : <Tag tone="error">없음</Tag>}</dd>
          <dt>근거 ID</dt><dd className="row">{page.cardIds.length ? cardFlags(page.cardIds, cards, d).map((f) => <CardChip key={f.id} id={f.id} status={f.status} excluded={f.excluded} affiliate={f.affiliate} />) : <Tag tone="error">없음</Tag>}</dd>
          <dt>핵심 메시지</dt>
          <dd>{page.themeIds.length ? page.themeIds.map((t) => { const th = d.themes?.find((x) => x.id === t); return <div key={t}><span className="mono">{t}</span> {th?.solution}</div>; }) : <Tag tone="error">없음</Tag>}</dd>
        </dl>
      </div>

      <div className="body-area">
        <div className="area-label row">본문 — 발주기관에 제출되는 내용 <span style={{ marginLeft: 'auto' }} className="row">
          {!editing && page.kind !== '조견표' && <button className="btn secondary sm" onClick={() => setEditing(true)} disabled={rewriting}>본문 고치기</button>}
          {prev && <button className="btn ghost sm" onClick={() => setShowPrev((v) => !v)}>{showPrev ? '직전 판 닫기' : `직전 판 보기 (판 ${prev.version})`}</button>}
        </span></div>
        {page.kind === '조견표' ? <div style={{ padding: 12 }}><ScoreSheet view={view} /></div> : editing ? (
          <div style={{ padding: 12 }} className="stack">
            <div className="field"><label>헤드라인</label><input className="input" value={headline} onChange={(e) => setHeadline(e.target.value)} /></div>
            {body.map((b, i) => (
              <div className="field" key={b.id}>
                <label>문단 {i + 1}</label>
                <textarea className="textarea" value={b.text} onChange={(e) => setBody(body.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))} />
              </div>
            ))}
            <button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setBody([...body, { id: `${page.id}-n${Date.now()}`, text: '', cardIds: [], checkIds: [] }])}>+ 문단 추가</button>
            <div className="row"><button className="btn" onClick={save}>저장 (새 판)</button><button className="btn secondary" onClick={() => { setEditing(false); setHeadline(page.headline); setBody(page.body); }}>취소</button></div>
          </div>
        ) : (
          <>
            <div style={{ padding: '12px 20px 4px' }}><h3>{page.headline}</h3></div>
            {page.body.length === 0 ? <p className="muted" style={{ padding: '4px 20px 16px' }}>헤드라인만 있습니다. 대표 페이지만 본문이 작성된 예시입니다. 수정 지시로 다시 쓰기를 요청하세요.</p> : page.body.map((p) => {
              const m = paragraphMark(p, cards, d);
              return (
                <div className="para-row" key={p.id}>
                  <p className={`para-text ${m ? `m-${m.kind}` : ''}`}>{p.text}</p>
                  <Mark p={p} view={view} />
                </div>
              );
            })}
            {page.visual && <VisualView v={page.visual} />}
          </>
        )}
      </div>

      {showPrev && prev && (
        <div className="card card-body" style={{ borderStyle: 'dashed' }}>
          <div className="row"><h4>직전 판 (판 {prev.version} · {fmt(prev.updatedAt)})</h4><span className="small muted">다음 판으로 바뀐 이유: {prev.reason}</span>
            <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => { api.revertPage(view.bid.id, page.id); setShowPrev(false); toast(`${page.id}를 판 ${prev.version}의 내용으로 되돌렸습니다`); }}>이 판으로 되돌리기</button>
          </div>
          <h3 style={{ marginTop: 8 }}>{prev.headline}</h3>
          {prev.body.length ? prev.body.map((b) => <p key={b.id} style={{ margin: '6px 0' }}>{b.text}</p>) : <p className="muted">(본문 없음)</p>}
          {prev.visual && <VisualView v={prev.visual} />}
        </div>
      )}

      {page.kind !== '조견표' && (
        <div className="card card-body">
          <h4>부분 수정 지시</h4>
          <p className="small muted" style={{ margin: '4px 0 8px' }}>이 페이지만 다시 씁니다. 다른 페이지는 바뀌지 않고, 지금 판은 직전 판으로 보존됩니다.</p>
          <textarea className="textarea" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="예: 월별 일정과 담당자를 표로 넣고, 기대 성과를 지표로 바꿔 주세요" />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn" disabled={!instruction.trim() || rewriting || missing.length > 0} onClick={() => { api.requestRewrite(view.bid.id, page.id, instruction.trim()); setInstruction(''); }}>{rewriting ? '다시 쓰는 중…' : '↻ 다시 쓰기'}</button>
            {missing.length > 0 && <span className="small" style={{ color: 'var(--error-700)' }}>연결 누락 페이지는 다시 쓸 수 없습니다.</span>}
            <span className="small muted">{DATA_SOURCE === 'sample' ? 'A단계: 예시 문장으로 다시 씁니다.' : 'AI가 이 페이지만 다시 씁니다(1~2분). 직전 판은 이력에 남습니다.'}</span>
          </div>
        </div>
      )}

      <div className="memo-area">
        <div className="area-label">내부 메모 — 제출 본문에 들어가지 않음 ({notes.length}건)</div>
        {notes.length ? (
          <ul style={{ margin: 0, padding: '8px 12px 8px 28px' }} className="stack">
            {notes.map((n) => <li key={n.id}><Tag tone={n.kind === '확인 필요' ? 'warning' : n.kind === '작성 지시' ? 'info' : 'secondary'}>{n.kind}</Tag> {n.content} <span className="small muted">{fmt(n.createdAt)}</span></li>)}
          </ul>
        ) : <p className="muted small" style={{ padding: 12 }}>메모가 없습니다.</p>}
      </div>
    </div>
  );
}

export function PagesView({ view }: { view: BidView }) {
  const d = view.data;
  const cards = cardIndex(useCards());
  const [sp, setSp] = useSearchParams();
  const evalFilter = sp.get('eval') ?? '';
  const [statusFilter, setStatusFilter] = useState('');
  const items = d.rfp?.evalItems ?? [];
  const pages = d.pages ?? [];
  const shown = pages.filter((p) => (!evalFilter || p.evalId === evalFilter) && (!statusFilter || pageStatus(p) === statusFilter));
  const sel = pages.find((p) => p.id === sp.get('page')) ?? shown.find((p) => p.kind !== '조견표') ?? pages[0];
  const setParam = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  return (
    <>
      <RecommendedBasisBanner view={view} />
      <div className="editor" style={{ marginTop: 12 }}>
        <div className="card">
          <div className="section-head" style={{ padding: '12px 14px' }}>
            <h3>페이지 목록</h3><span className="muted small">{shown.length}/{pages.length}쪽</span>
            <div className="stack" style={{ width: '100%' }}>
              <select className="select" value={evalFilter} onChange={(e) => setParam('eval', e.target.value)} aria-label="평가항목 거르기">
                <option value="">모든 평가항목</option>
                {(d.outline ?? []).map((o) => <option key={o.evalId} value={o.evalId}>{items.find((e) => e.id === o.evalId)?.name}</option>)}
              </select>
              <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="작성 상태 거르기">
                <option value="">모든 작성 상태</option>
                {['작성됨', '헤드라인만', '작성 불가', '다시 작성 필요'].map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="page-list">
            {shown.map((p) => {
              const st = pageStatus(p);
              const iss = pageEvidenceIssues(p, cards, d);
              return (
                <a key={p.id} className={`page-item ${sel?.id === p.id ? 'active' : ''}`} href={`#/bids/${view.bid.id}/3?tab=pages&page=${p.id}`} onClick={(e) => { e.preventDefault(); setParam('page', p.id); }} data-page={p.id}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong className="mono">{p.id}</strong>
                    <PageStatusTag s={st} />
                    {iss.banned.length > 0 && <Tag tone="error" sym="✕">사용 금지 근거</Tag>}
                    {iss.excluded.length > 0 && <Tag tone="error" sym="⊘">제외 근거</Tag>}
                  </div>
                  <div style={{ marginTop: 2 }}>{p.headline}</div>
                  <div className="small muted">
                    {p.kind === '조견표' ? '조견표' : <>요구 {p.reqIds.join(',') || '없음'} · 근거 {p.cardIds.join(',') || '없음'} · 메시지 {p.themeIds.map((t) => `${t}: ${(d.themes?.find((x) => x.id === t)?.solution ?? '').slice(0, 18)}…`).join(' / ') || '없음'}</>}
                  </div>
                  <div className="small muted">판 {p.version} · 수정 {fmt(p.updatedAt)}</div>
                </a>
              );
            })}
          </div>
        </div>
        <div>{sel ? <PageEditor view={view} page={sel} /> : <Notice tone="neutral">페이지를 고르세요.</Notice>}</div>
      </div>
    </>
  );
}
