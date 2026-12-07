import { useState } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { api, DATA_SOURCE, useProfile } from '../data/api';
import { isAffiliate, isStale } from '../data/derive';
import type { CardStatus, CardType, CardUsage, Profile as ProfileT } from '../types';
import { Async, CardChip, CardStatusTag, Empty, Icon, Modal, Notice, PageHero, Section, Tag, toast, useOpenCard } from '../components/ui';
import { AffiliateTag, CARD_FIELDS, CARD_TYPES, CARD_USAGES, JM, StaleTag } from '../components/CardDetail';

const AFFILIATES = ['위너스제이엠', '제이엠코아', '미래솔'];

function NewCardModal({ onClose }: { onClose: () => void }) {
  const open = useOpenCard();
  const [type, setType] = useState<CardType>('실적');
  const [title, setTitle] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [entity, setEntity] = useState(JM);
  const [usage, setUsage] = useState<CardUsage>('일반 경험');
  const [usageTouched, setUsageTouched] = useState(false);
  const [baseDate, setBaseDate] = useState('2026-12');
  const [tried, setTried] = useState(false);
  const entityBad = type === '실적' && !entity.trim();
  const setEnt = (e: string) => {
    setEntity(e);
    if (!usageTouched) setUsage(e.trim() && e.trim() !== JM ? '참고' : '일반 경험'); // 관계사 카드 기본 용도 = 참고 (FE-14)
  };
  const save = async () => {
    setTried(true);
    if (!title.trim() || entityBad) return;
    const id = await api.createCard({ type, title: title.trim(), fields, usage, status: '미확인', baseDate, entity: entity.trim(), source: '담당자 입력' });
    toast(`${id} 카드를 만들었습니다 (미확인)`);
    onClose();
    open(id);
  };
  return (
    <Modal title="새 카드" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>취소</button><button className="btn" onClick={save}>저장</button></>}>
      <Notice tone="neutral">새 카드는 "미확인"으로 들어옵니다. 원본 증빙을 확인한 뒤 "확인됨"으로 바꾸세요.</Notice>
      <div className="grid g2">
        <div className="field"><label>종류</label><select className="select" value={type} onChange={(e) => { setType(e.target.value as CardType); setFields({}); }}>{CARD_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
        <div className="field"><label>기준일</label><input className="input" type="month" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} /></div>
      </div>
      <div className={`field ${tried && !title.trim() ? 'invalid' : ''}`}><label>제목 (필수)</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />{tried && !title.trim() && <span className="error-text">제목을 적어 주세요.</span>}</div>
      {CARD_FIELDS[type].map((f) => (
        <div className="field" key={f}><label>{f}</label><input className="input" value={fields[f] ?? ''} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} />{f === '성명' && <span className="hint">화면과 출력물에서는 마스킹되어 표시됩니다.</span>}</div>
      ))}
      <div className={`field ${tried && entityBad ? 'invalid' : ''}`}>
        <label>수행 법인{type === '실적' ? ' (필수)' : ''}</label>
        <div className="row">
          <input className="input" style={{ flex: 1 }} value={entity} onChange={(e) => setEnt(e.target.value)} aria-label="수행 법인" />
          {[JM, ...AFFILIATES].map((a) => <button key={a} type="button" className="chip" onClick={() => setEnt(a)}>{a}</button>)}
        </div>
        {tried && entityBad && <span className="error-text">실적 카드는 수행 법인이 있어야 저장됩니다.</span>}
        {entity.trim() && entity.trim() !== JM && <span className="hint">관계사(별도 법인) 카드입니다 — 용도 기본값은 "참고"입니다.</span>}
      </div>
      <div className="field"><label>용도</label><select className="select" value={usage} onChange={(e) => { setUsage(e.target.value as CardUsage); setUsageTouched(true); }} aria-label="용도">{CARD_USAGES.map((u) => <option key={u}>{u}</option>)}</select></div>
    </Modal>
  );
}

function MapView({ p }: { p: ProfileT }) {
  const cards = new Map(p.cards.map((c) => [c.id, c]));
  if (!p.areas.length) return <Empty next="2026 운영제안서 등에서 카드 후보를 추출하거나 사업영역을 등록하세요." />;
  return (
    <div className="grid g3">
      {p.areas.map((a) => (
        <div key={a.id} className="card card-body" style={a.separateEntity ? { borderStyle: 'dashed', borderColor: 'var(--secondary)' } : undefined}>
          <div className="row"><h3>{a.name}</h3>{a.separateEntity && <Tag tone="secondary" sym="⧉">별도 법인</Tag>}<Tag tone="neutral" sym="▤">카드 {a.cardIds.length}개</Tag></div>
          {a.separateEntity && <p className="small" style={{ color: 'var(--secondary-700)', marginTop: 4 }}>별도 법인 — 제이엠커리어 직접 실적으로 합산 금지, 협력·활용 범위 확인 후 사용</p>}
          <h4 style={{ marginTop: 10 }} className="small muted">세부 사업</h4>
          <p>{a.details.join(', ')}</p>
          <h4 style={{ marginTop: 8 }} className="small muted">강점으로 쓰기 좋은 RFP 유형</h4>
          <p>{a.rfpTypes.join(', ')}</p>
          <div className="row" style={{ marginTop: 10 }}>{a.cardIds.map((id) => <CardChip key={id} id={id} status={cards.get(id)?.status ?? '없음'} affiliate={cards.get(id) ? isAffiliate(cards.get(id)!) : false} />)}</div>
        </div>
      ))}
    </div>
  );
}

function CardsView({ p }: { p: ProfileT }) {
  const open = useOpenCard();
  const [type, setType] = useState('');
  const [usage, setUsage] = useState('');
  const [status, setStatus] = useState('');
  const [age, setAge] = useState('');
  const [q, setQ] = useState('');
  const list = p.cards.filter((c) =>
    (!type || c.type === type) && (!usage || c.usage === usage) && (!status || c.status === status) &&
    (!age || (age === 'stale' ? isStale(c) : !isStale(c))) &&
    (!q || `${c.id} ${c.title} ${c.entity} ${Object.values(c.fields).join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <Section title="카드 목록" sub={`${list.length}건 표시 / 전체 ${p.cards.length}건`} flush>
      <div className="row" style={{ padding: '12px 24px' }}>
        <select className="select" style={{ width: 150 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="종류"><option value="">모든 종류</option>{CARD_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="select" style={{ width: 130 }} value={usage} onChange={(e) => setUsage(e.target.value)} aria-label="용도"><option value="">모든 용도</option>{CARD_USAGES.map((u) => <option key={u}>{u}</option>)}</select>
        <select className="select" style={{ width: 130 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="상태"><option value="">모든 상태</option>{(['확인됨', '미확인', '사용 금지'] as CardStatus[]).map((s) => <option key={s}>{s}</option>)}</select>
        <select className="select" style={{ width: 150 }} value={age} onChange={(e) => setAge(e.target.value)} aria-label="기준일"><option value="">모든 기준일</option><option value="stale">낡은 카드(12개월 이상)</option><option value="fresh">최근 12개월</option></select>
        <input className="input" style={{ width: 220 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기 (ID, 제목, 법인…)" aria-label="찾기" />
        {status && <Tag tone="primary">{status} {list.length}건</Tag>}
      </div>
      {list.length === 0 ? <Empty title="해당하는 카드가 없습니다" next="거르기 조건을 바꾸거나 새 카드를 만드세요." /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>ID</th><th>제목</th><th>종류</th><th>용도</th><th>상태</th><th>기준일</th><th>수행 법인</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => open(c.id)}>
                  <td className="mono">{c.id}</td>
                  <td><strong>{c.title}</strong>{c.source && <div className="small muted">출처: {c.source}</div>}</td>
                  <td className="nowrap">{c.type}</td>
                  <td className="nowrap">{c.usage}</td>
                  <td><CardStatusTag status={c.status} /></td>
                  <td className="nowrap">{c.baseDate.replace('-', '.')}<div><StaleTag card={c} /></div></td>
                  <td>{c.entity}{isAffiliate(c) && <div><AffiliateTag /></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

export default function Profile() {
  const r = useProfile();
  const [sp] = useSearchParams();
  const tab = sp.get('tab') ?? 'map';
  const [creating, setCreating] = useState(false);
  return (
    <>
      <nav className="crumbs"><strong>사업영역 프로필</strong><span className="sep">·</span><span>입찰과 무관한 상시 자산</span></nav>
      <PageHero
        eyebrow="COMPANY PROFILE"
        title="사업영역 프로필"
        desc={'회사만 가진 데이터를 카드로 관리합니다. "확인됨"이 아닌 카드는 제안서 본문에 확정 표현으로 들어가지 않습니다.'}
        actions={
          <>
            <button className="btn secondary" onClick={async () => { const ids = await api.extractCandidates(); if (ids.length) toast(`카드 후보 ${ids.length}개를 추출했습니다 — 전부 "미확인"`); }}>문서에서 카드 후보 추출{DATA_SOURCE === 'sample' ? ' (예시)' : ''}</button>
            <button className="btn" onClick={() => setCreating(true)}><Icon name="plus" />새 카드</button>
          </>
        }
      />
      <Async r={r}>
        {(p) => {
          const total = p.cards.length;
          const ok = p.cards.filter((c) => c.status === '확인됨').length;
          return (
            <>
              <div className="grid g4" style={{ marginBottom: 16 }}>
                <div className="stat"><div className="stat-label">전체 카드</div><div className="stat-value">{total}개</div></div>
                <div className="stat"><div className="stat-label">"확인됨" 비율</div><div className="stat-value" data-testid="verified-ratio">{total ? Math.round((ok / total) * 100) : 0}% <span className="small muted">({ok}/{total})</span></div></div>
                <div className="stat"><div className="stat-label">미확인 · 사용 금지</div><div className="stat-value">{p.cards.filter((c) => c.status === '미확인').length} · {p.cards.filter((c) => c.status === '사용 금지').length}</div></div>
                <div className="stat"><div className="stat-label">낡은 카드 (기준일 12개월 이상)</div><div className="stat-value">{p.cards.filter((c) => isStale(c)).length}개</div></div>
              </div>
              <div className="sub-tabs">
                <NavLink to="?tab=map" className={() => (tab === 'map' ? 'active' : '')}>사업영역 맵</NavLink>
                <NavLink to="?tab=cards" className={() => (tab === 'cards' ? 'active' : '')}>카드 목록</NavLink>
              </div>
              {tab === 'map' ? <MapView p={p} /> : total ? <CardsView p={p} /> : <Section title="카드 목록"><Empty next="문서에서 카드 후보를 추출하거나 새 카드를 만드세요." /></Section>}
            </>
          );
        }}
      </Async>
      {creating && <NewCardModal onClose={() => setCreating(false)} />}
    </>
  );
}
