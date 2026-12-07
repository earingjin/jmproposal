import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BidView } from '../data/api';
import { api, useCards } from '../data/api';
import { cardFlags, cardIndex, fmt, isAffiliate, isStale } from '../data/derive';
import { latestDecision } from '../data/pipeline';
import type { BidData, EvalItem, EvidenceDecision, ProfileCard, ReqType } from '../types';
import {
  CardChip, CardStatusTag, EligTag, Empty, FactTag, InterpTag, Notice, PageRef, ReasonModal, ReqTypeTag, Section, Tag, Val, VerdictTag,
} from '../components/ui';
import { AffiliateTag, StaleTag } from '../components/CardDetail';
import { StageGate, useTab } from './BidWorkspace';
import { NavLink } from 'react-router-dom';

const TABS = [
  { key: 'rfp', label: '① RFP 분석서' },
  { key: 'fit', label: '② 적합도·G1' },
  { key: 'strengths', label: '③ 특장점·G2' },
];

export function SubTabs({ tabs, tab }: { tabs: { key: string; label: string }[]; tab: string }) {
  return (
    <div className="sub-tabs" role="tablist">
      {tabs.map((t) => (
        <NavLink key={t.key} to={`?tab=${t.key}`} className={() => (t.key === tab ? 'active' : '')}>{t.label}</NavLink>
      ))}
    </div>
  );
}

/** 평가항목 이름·배점 (화면 2·3·4가 같은 값을 쓴다) */
export const evalName = (items: EvalItem[], id: string | null) => {
  const e = items.find((x) => x.id === id);
  return e ? `${e.name}(${e.points})` : (id ?? '—');
};

/* ═════════ ① RFP 분석서 (FE-04) ═════════ */
function EvalTable({ items }: { items: EvalItem[] }) {
  const children = (pid: string | null) => items.filter((e) => e.parentId === pid);
  const rows: { e: EvalItem; depth: number }[] = [];
  const walk = (pid: string | null, depth: number) => children(pid).forEach((e) => { rows.push({ e, depth }); walk(e.id, depth + 1); });
  walk(null, 0);
  const top = children(null);
  const total = top.reduce((a, e) => a + e.points, 0);
  const mismatched = items.filter((e) => { const c = children(e.id); return c.length > 0 && c.reduce((a, x) => a + x.points, 0) !== e.points; });
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>평가항목</th><th>구분</th><th className="num">배점</th><th>평가 내용</th><th>원문</th></tr></thead>
        <tbody>
          {rows.map(({ e, depth }) => (
            <tr key={e.id} className={`indent-${Math.min(depth, 2)}`}>
              <td style={{ fontWeight: depth === 0 ? 700 : depth === 1 ? 600 : 400 }}><span className="mono muted">{e.id}</span> {e.name}</td>
              <td><Tag tone={e.kind === '가격' ? 'tertiary' : e.kind === '계량' ? 'info' : e.kind === '비계량' ? 'secondary' : 'neutral'}>{e.kind}</Tag></td>
              <td className="num"><strong>{e.points}</strong></td>
              <td className="small">{e.criteria.length ? e.criteria.join(' / ') : '—'}</td>
              <td><PageRef page={e.page} /></td>
            </tr>
          ))}
          <tr className="total">
            <td>합계</td><td></td><td className="num">{total}</td>
            <td colSpan={2}>
              {top.map((e) => `${e.name} ${e.points}`).join(' + ')} = {total}{' '}
              {mismatched.length ? <Tag tone="error" sym="✕">하위 합계 불일치: {mismatched.map((m) => m.name).join(', ')}</Tag> : <Tag tone="success" sym="✓">하위 항목 합계 일치</Tag>}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Requirements({ data }: { data: BidData }) {
  const [filter, setFilter] = useState<ReqType | '전체'>('전체');
  const reqs = data.rfp!.requirements;
  const shown = filter === '전체' ? reqs : reqs.filter((r) => r.type === filter);
  const pagesOf = (rid: string) => (data.pages ?? []).filter((p) => p.reqIds.includes(rid)).map((p) => p.id);
  const count = (t: ReqType) => reqs.filter((r) => r.type === t).length;
  return (
    <>
      <div className="row" style={{ padding: '12px 24px' }}>
        {(['전체', '필수', '목표', '우대'] as const).map((t) => (
          <button key={t} className={`btn sm ${filter === t ? '' : 'secondary'}`} onClick={() => setFilter(t)}>
            {t} {t === '전체' ? reqs.length : count(t)}건
          </button>
        ))}
        <span className="muted small" style={{ marginLeft: 'auto' }}>표시 {shown.length}건 · 쪽수를 누르면 원문 인용이 보입니다</span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>ID</th><th>구분</th><th>요구사항</th><th>원문</th><th>대응 페이지</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const pg = pagesOf(r.id);
              return (
                <tr key={r.id}>
                  <td className="mono nowrap">{r.id}</td>
                  <td><ReqTypeTag t={r.type} /></td>
                  <td>{r.text}</td>
                  <td><PageRef page={r.page} quote={r.quote} /></td>
                  <td className="small">{data.pages ? (pg.length ? pg.join(', ') : <Tag tone="error" sym="✕">누락</Tag>) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function RfpReport({ view }: { view: BidView }) {
  const d = view.data;
  const rfp = d.rfp!;
  const groups = ['제출 조건', '기준값', '참가자격', '일정'] as const;
  return (
    <>
      <Notice tone="neutral" sym="▣">
        <FactTag /> 는 RFP 원문에서 추출한 사실, <InterpTag /> 은 사실을 바탕으로 한 해석입니다. 모든 항목에 원문 쪽수가 붙어 있고, 찾지 못한 항목은 <span className="missing">미추출</span>로 둡니다.
      </Notice>
      <div style={{ height: 16 }} />
      <div className="grid g2">
        <Section title={<>사업 개요 <FactTag /></>}>
          <dl className="kv">
            {rfp.overview.map((o) => (
              <Fragment key={o.label}>
                <dt>{o.label}</dt>
                <dd><Val v={o.value} /> {o.value && <PageRef page={o.page} />}</dd>
              </Fragment>
            ))}
          </dl>
          <div className="divider" />
          <h4 style={{ marginBottom: 8 }}>발주기관이 명시한 문제</h4>
          <ol style={{ margin: 0, paddingLeft: 20 }} className="stack">
            {rfp.problems.map((p, i) => <li key={i}>{p.text} <PageRef page={p.page} /></li>)}
          </ol>
        </Section>
        <Section title={<>발주 의도 <InterpTag /></>} sub="해석입니다. 원문의 사실이 아니며 근거 쪽수를 함께 봅니다">
          <div className="stack">
            {rfp.intents.map((it) => (
              <div className="interp" key={it.question}>
                <div className="row"><strong>{it.question}?</strong><InterpTag /></div>
                <p style={{ margin: '4px 0' }}>{it.interpretation}</p>
                <div className="row small muted">근거 원문: {it.pages.map((p) => <PageRef key={p} page={p} />)}</div>
              </div>
            ))}
          </div>
        </Section>
      </div>
      <Section title={<>평가항목·배점 <FactTag /></>} sub="이 표의 이름·배점은 적합도, 목차, 모의 평가에서 그대로 쓰입니다" flush>
        <EvalTable items={rfp.evalItems} />
      </Section>
      <Section title={<>요구사항 대응표 <FactTag /></>} flush>
        <Requirements data={d} />
      </Section>
      <Section title={<>참가자격·제출 조건·일정 <FactTag /></>} flush>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>구분</th><th>항목</th><th>값</th><th>원문</th><th>비고</th></tr></thead>
            <tbody>
              {groups.flatMap((g) =>
                rfp.conditions.filter((c) => c.group === g).map((c) => (
                  <tr key={c.id} style={c.id === 'C-LEN' || c.id === 'C-LEN-PENALTY' ? { background: 'var(--tertiary-50)' } : undefined}>
                    <td className="nowrap"><Tag tone="neutral">{g}</Tag></td>
                    <td className="nowrap"><strong>{c.item}</strong></td>
                    <td><Val v={c.value} why={c.note} /></td>
                    <td>{c.value === null ? <span className="muted">—</span> : <PageRef page={c.page} quote={c.quote} />}</td>
                    <td className="small muted">{c.note ?? (c.id === 'C-LEN' ? '규칙 검사 기준값(분량)' : c.numeric != null && c.group === '기준값' ? '규칙 검사 기준값' : '')}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </Section>
      <div className="grid g2">
        <Section title={<>전년 대비 변경 <FactTag /></>} flush>
          <table className="table">
            <thead><tr><th>항목</th><th>내용</th><th>원문</th></tr></thead>
            <tbody>{rfp.changes.map((c) => <tr key={c.item}><td className="nowrap"><strong>{c.item}</strong></td><td>{c.detail}</td><td><PageRef page={c.page} /></td></tr>)}</tbody>
          </table>
        </Section>
        <Section title="문서 간 수치 불일치" sub={`${rfp.mismatches.length}건 — 확인 필요 목록에도 올라 있습니다`} flush>
          {rfp.mismatches.length === 0 ? <Empty title="불일치가 없습니다" next="권장·선택 자료를 더 올리면 문서 간 대조 범위가 넓어집니다." /> : (
            <table className="table">
              <thead><tr><th>항목</th><th>값과 출처</th></tr></thead>
              <tbody>
                {rfp.mismatches.map((m) => (
                  <tr key={m.id}>
                    <td className="nowrap"><Tag tone="error" sym="≠">수치 불일치</Tag><div><strong>{m.item}</strong></div></td>
                    <td>
                      <div className="stack">
                        {m.values.map((v, i) => (
                          <div key={i} className="row"><strong>{v.value}</strong><span className="muted">({v.source})</span><PageRef page={v.page} source={v.source === 'RFP' ? 'RFP' : '과거 제안서'} /></div>
                        ))}
                        <span className="small">{m.item} {m.values.map((v) => `${v.value}(${v.source === 'RFP' ? 'RFP' : '과거 제안서'})`).join(' vs ')}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </>
  );
}

/* ═════════ ② 적합도·G1 (FE-05) ═════════ */
export function GateBox({ view, gate, title, options, help }: { view: BidView; gate: 'G1' | 'G2' | 'G3' | 'G4' | 'G5'; title: string; options: string[]; help: string }) {
  const [open, setOpen] = useState(false);
  const cur = latestDecision(view.data.decisions, gate);
  return (
    <div className="card card-body" style={{ borderColor: cur ? 'var(--success)' : 'var(--tertiary)', borderWidth: 2 }}>
      <div className="row">
        <h3>{gate} {title}</h3>
        {cur ? <Tag tone="success" sym="✓">결정됨: {cur.what}</Tag> : <Tag tone="tertiary" sym="!">미결 — 판단 필요</Tag>}
        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setOpen(true)}>{cur ? '판단 바꾸기' : `${gate} 판단 입력`}</button>
      </div>
      <p className="muted small" style={{ marginTop: 6 }}>{help}</p>
      {cur && <p className="small" style={{ marginTop: 6 }}>이유: {cur.why} · {cur.who} · {fmt(cur.at)} · {cur.version}</p>}
      {open && (
        <ReasonModal
          title={`${gate} ${title}`}
          options={options}
          onClose={() => setOpen(false)}
          onSave={(choice, reason) => { api.decide(view.bid.id, gate, choice, reason); setOpen(false); }}
        />
      )}
    </div>
  );
}

/** 참가자격 판정: 근거 카드가 "확인됨"이 아니면 "충족"이 아니라 "확인 필요" (FE-05) */
export function eligVerdict(e: { verdict: '충족' | '확인 필요' | '미충족'; cardIds: string[] }, cards: Map<string, ProfileCard>) {
  if (!e.cardIds.length) return e.verdict;
  const st = e.cardIds.map((id) => cards.get(id)?.status);
  if (st.some((s) => s === '사용 금지' || !s)) return '확인 필요';
  return st.every((s) => s === '확인됨') ? '충족' : '확인 필요';
}

function FitView({ view }: { view: BidView }) {
  const d = view.data;
  const fit = d.fit!;
  const items = d.rfp?.evalItems ?? [];
  const cards = cardIndex(useCards());
  const [sortDesc, setSortDesc] = useState<boolean | null>(null);
  const verdicts = fit.evalVerdicts.map((v) => ({ ...v, item: items.find((e) => e.id === v.evalId) }));
  const sorted = sortDesc === null ? verdicts : [...verdicts].sort((a, b) => ((a.item?.points ?? 0) - (b.item?.points ?? 0)) * (sortDesc ? -1 : 1));
  const chips = (ids: string[]) => cardFlags(ids, cards, d).map((f) => <CardChip key={f.id} id={f.id} status={f.status} excluded={f.excluded} affiliate={f.affiliate} />);
  return (
    <>
      <GateBox view={view} gate="G1" title="입찰 참여" options={['참여', '불참', '보류']} help="판단하지 않아도 진행은 멈추지 않습니다. 결정은 결정 기록에 누가·언제·어느 판·무엇을·왜로 남습니다." />
      <div style={{ height: 16 }} />
      <Section title="참가자격" sub="근거 카드가 확인되지 않은 항목은 '충족'이 아니라 '확인 필요'로 표시합니다" flush>
        <table className="table">
          <thead><tr><th>자격 요건</th><th>판정</th><th>근거 카드</th><th>원문</th><th>메모</th></tr></thead>
          <tbody>
            {fit.eligibility.map((e) => (
              <tr key={e.item}><td><strong>{e.item}</strong></td><td><EligTag v={eligVerdict(e, cards)} /></td><td><div className="row">{e.cardIds.length ? chips(e.cardIds) : <span className="muted">없음</span>}</div></td><td><PageRef page={e.page} /></td><td className="small">{e.note}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>
      <div className="grid g2">
        <Section title="직접 해당 사업영역">
          <div className="stack">
            {fit.directAreas.map((a) => (
              <div key={a.area} className="fact">
                <div className="row"><Tag tone="success" sym="●">직접 해당</Tag><strong>{a.area}</strong></div>
                <p className="small" style={{ margin: '6px 0' }}>{a.reason}</p>
                <div className="row">{chips(a.cardIds)}</div>
              </div>
            ))}
          </div>
        </Section>
        <Section title="인접 영역에서 가져올 역량">
          <div className="stack">
            {fit.adjacentAreas.map((a) => (
              <div key={a.area} className="fact" style={{ borderStyle: 'dashed' }}>
                <div className="row"><Tag tone="info" sym="◐">인접 활용</Tag><strong>{a.area}</strong><Tag tone="neutral">직접 수행 아님</Tag></div>
                <p className="small" style={{ margin: '6px 0' }}>{a.use}</p>
                <div className="row">{chips(a.cardIds)}</div>
              </div>
            ))}
          </div>
        </Section>
      </div>
      <div className="grid g2">
        <Section title="공백" sub="대응할 근거가 없는 요구">
          <ul className="stack" style={{ margin: 0, paddingLeft: 18 }}>
            {fit.gaps.map((g) => <li key={g.text}><strong>{g.text}</strong> <span className="muted small">관련 요구 {g.reqIds.join(', ')}</span></li>)}
          </ul>
        </Section>
        <Section title="위험">
          <ul className="stack" style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>
            {fit.risks.map((r) => (
              <li key={r.text} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <Tag tone={r.level === '높음' ? 'error' : r.level === '중간' ? 'warning' : 'neutral'} sym={r.level === '높음' ? '▲' : '△'}>{r.level}</Tag>
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <Section title="평가항목별 판정" sub="배점 머리글을 누르면 정렬됩니다" flush>
        <table className="table">
          <thead>
            <tr>
              <th>평가항목</th>
              <th className="num sortable" onClick={() => setSortDesc((s) => (s === null ? true : !s))}>배점 {sortDesc === null ? '↕' : sortDesc ? '↓ 큰 순' : '↑ 작은 순'}</th>
              <th>판정</th><th>이유</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((v) => (
              <tr key={v.evalId}><td><strong>{v.item?.name ?? v.evalId}</strong> <span className="muted small">{v.item?.kind}</span></td><td className="num"><strong>{v.item?.points ?? '—'}</strong></td><td><VerdictTag v={v.verdict} /></td><td>{v.reason}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

/* ═════════ ③ 특장점·G2 (FE-06) ═════════ */
export function EvidenceWarnings({ ids, view, cards }: { ids: string[]; view: BidView; cards: Map<string, ProfileCard> }) {
  const f = cardFlags(ids, cards, view.data);
  return (
    <div className="row">
      {f.some((x) => x.status === '사용 금지') && <Tag tone="error" sym="✕">사용 금지 근거 — 쓰지 않음</Tag>}
      {f.some((x) => x.excluded) && <Tag tone="error" sym="⊘">G2 제외 근거 — 영향 있음</Tag>}
      {f.some((x) => x.status === '미확인') && <Tag tone="warning" sym="?">미확인 근거 — 본문에 확정 표현 불가</Tag>}
      {f.some((x) => x.affiliate) && <AffiliateTag />}
    </div>
  );
}

function StrengthsView({ view }: { view: BidView }) {
  const d = view.data;
  const items = d.rfp?.evalItems ?? [];
  const allCards = useCards();
  const cards = cardIndex(allCards);
  const [open, setOpen] = useState<Record<string, boolean>>({ 'E-N5': true });
  const [showReasons, setShowReasons] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<EvidenceDecision | null>(null);
  const strengths = d.strengths!;
  const evalIds = [...new Set(strengths.map((s) => s.evalId))].sort((a, b) => (items.find((e) => e.id === b)?.points ?? 0) - (items.find((e) => e.id === a)?.points ?? 0));
  const usedCardIds = [...new Set(strengths.flatMap((s) => s.cardIds))];
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const impact = (cid: string) => ({
    st: strengths.filter((s) => s.cardIds.includes(cid)).map((s) => s.id),
    pg: (d.pages ?? []).filter((p) => p.cardIds.includes(cid)).map((p) => p.id),
  });
  return (
    <>
      <GateBox view={view} gate="G2" title="회사 근거 사용" options={['검토 완료']} help="아래 '근거 카드별 판단'에서 개별 또는 일괄로 채택·제외·보류합니다. 판단하지 않은 근거 중 미확인 카드는 본문에서 자동으로 계획 문체로 낮춰 씁니다." />
      <div style={{ height: 16 }} />
      <Section title="평가항목별 강점" sub="평가항목마다 핵심 강점 2~3개만 남깁니다. 항목을 눌러 펴세요" flush>
        {evalIds.map((eid) => {
          const ev = items.find((e) => e.id === eid);
          const list = strengths.filter((s) => s.evalId === eid);
          const isOpen = !!open[eid];
          return (
            <div key={eid} style={{ borderBottom: '1px solid var(--n-200)' }}>
              <button className="row" style={{ width: '100%', padding: '12px 24px', background: isOpen ? 'var(--primary-50)' : '#fff', border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setOpen({ ...open, [eid]: !isOpen })} aria-expanded={isOpen}>
                <span aria-hidden>{isOpen ? '▾' : '▸'}</span>
                <strong>{ev?.name}</strong><span className="muted">배점 {ev?.points}</span>
                <Tag tone="neutral">강점 {list.length}개</Tag>
              </button>
              {isOpen && (
                <div style={{ padding: '8px 24px 16px' }} className="stack">
                  {list.map((s) => (
                    <div key={s.id} className="fact">
                      <div className="row"><span className="mono muted">{s.id}</span><strong>{s.text}</strong></div>
                      <div className="row" style={{ marginTop: 6 }}>
                        <span className="small muted">근거 카드</span>
                        {cardFlags(s.cardIds, cards, d).map((f) => <CardChip key={f.id} id={f.id} status={f.status} excluded={f.excluded} affiliate={f.affiliate} />)}
                      </div>
                      <div style={{ marginTop: 6 }}><EvidenceWarnings ids={s.cardIds} view={view} cards={cards} /></div>
                      <button className="linkbtn small" style={{ marginTop: 6 }} onClick={() => setShowReasons({ ...showReasons, [s.id]: !showReasons[s.id] })}>{showReasons[s.id] ? '선별 이유 접기' : '선별 이유 보기'}</button>
                      {showReasons[s.id] && (
                        <dl className="kv small" style={{ marginTop: 6 }}>
                          <dt>관련성</dt><dd>{s.reasons.relevance}</dd>
                          <dt>증빙 강도</dt><dd>{s.reasons.evidence}</dd>
                          <dt>모방 난이도</dt><dd>{s.reasons.inimitability}</dd>
                          <dt>최신성</dt><dd>{s.reasons.recency}</dd>
                        </dl>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Section>
      <Section
        title="근거 카드별 판단 (G2)"
        sub={`${usedCardIds.length}개 카드`}
        actions={
          <>
            <span className="small muted">선택 {selected.length}개</span>
            {(['채택', '제외', '보류'] as const).map((x) => (
              <button key={x} className={`btn sm ${x === '제외' ? 'danger' : 'secondary'}`} disabled={!selected.length} onClick={() => setBulk(x)}>선택 일괄 {x}</button>
            ))}
          </>
        }
        flush
      >
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="전체 선택" checked={selected.length === usedCardIds.length} onChange={(e) => setSelected(e.target.checked ? usedCardIds : [])} /></th>
                <th>카드</th><th>용도</th><th>상태</th><th>기준일</th><th>수행 법인</th><th>G2 판단</th><th>영향</th>
              </tr>
            </thead>
            <tbody>
              {usedCardIds.map((cid) => {
                const c = cards.get(cid);
                const dec = d.evidenceDecisions[cid];
                const im = impact(cid);
                return (
                  <tr key={cid} className={selected.includes(cid) ? 'selected' : ''}>
                    <td><input type="checkbox" aria-label={`${cid} 선택`} checked={selected.includes(cid)} onChange={() => toggle(cid)} /></td>
                    <td><CardChip id={cid} status={c?.status ?? '없음'} affiliate={c ? isAffiliate(c) : false} /><div className="small">{c?.title}</div></td>
                    <td className="nowrap">{c?.usage}</td>
                    <td><CardStatusTag status={c?.status ?? '없음'} /></td>
                    <td className="nowrap">{c?.baseDate.replace('-', '.')} {c && isStale(c) && <div><StaleTag card={c} /></div>}</td>
                    <td>{c?.entity}{c && isAffiliate(c) && <div><AffiliateTag /></div>}</td>
                    <td className="nowrap">
                      {dec ? <Tag tone={dec === '채택' ? 'success' : dec === '제외' ? 'error' : 'neutral'} sym={dec === '채택' ? '✓' : dec === '제외' ? '⊘' : '…'}>{dec}</Tag> : <Tag tone="tertiary" sym="!">미결</Tag>}
                    </td>
                    <td className="small">{dec === '제외' ? <span style={{ color: 'var(--error-700)', fontWeight: 700 }}>⚠ 강점 {im.st.join(', ')}{im.pg.length ? ` · 페이지 ${im.pg.join(', ')}` : ''} 영향</span> : <span className="muted">강점 {im.st.length} · 페이지 {im.pg.length}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      {bulk && (
        <ReasonModal
          title={`선택한 근거 ${selected.length}개 → ${bulk}`}
          description={<p className="small">{selected.join(', ')}</p>}
          onClose={() => setBulk(null)}
          onSave={(_, reason) => { api.setEvidenceDecisions(view.bid.id, selected, bulk, reason); setBulk(null); setSelected([]); }}
        />
      )}
    </>
  );
}

export default function Screen2({ view }: { view: BidView }) {
  const [tab] = useTab('rfp');
  const d = view.data;
  return (
    <>
      <SubTabs tabs={TABS} tab={tab} />
      {tab === 'rfp' && <StageGate view={view} stage={1} has={!!d.rfp}><RfpReport view={view} /></StageGate>}
      {tab === 'fit' && <StageGate view={view} stage={2} has={!!d.fit}><FitView view={view} /></StageGate>}
      {tab === 'strengths' && <StageGate view={view} stage={3} has={!!d.strengths}><StrengthsView view={view} /></StageGate>}
      {!['rfp', 'fit', 'strengths'].includes(tab) && <Notice tone="warning">알 수 없는 탭입니다. <Link to="?tab=rfp">RFP 분석서로</Link></Notice>}
    </>
  );
}
