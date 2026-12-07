import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { CardStatus, CardType, CardUsage, ProfileCard } from '../types';
import { api, useBidList, useCards, useSession } from '../data/api';
import { fmt, isAffiliate, isStale, maskName } from '../data/derive';
import { CardStatusTag, Drawer, Modal, Notice, Tag, toast } from './ui';

export const CARD_TYPES: CardType[] = ['사업영역', '실적', '인력', '프로그램·솔루션', '인프라·인증', '협력 네트워크', '경험 지식'];
export const CARD_USAGES: CardUsage[] = ['적격·계량', '일반 경험', '참고'];
export const CARD_FIELDS: Record<CardType, string[]> = {
  사업영역: ['영역명', '대상 고객', '제공 서비스', '대표 실적 ID', '관련 인력·프로그램 ID'],
  실적: ['사업명', '발주기관', '기간', '금액', '역할', '성과 수치와 산식', '증빙 종류·위치'],
  인력: ['성명', '전문 분야', '자격', '경력', '소속·계약 관계', '투입 가능 여부', '기준일'],
  '프로그램·솔루션': ['내용', '대상', '운영 실적', '상태'],
  '인프라·인증': ['지사·센터', '인증·수상(유효기간)', '시스템'],
  '협력 네트워크': ['기관·기업', '협력 범위', '문서 근거', '공개 동의 여부'],
  '경험 지식': ['수주·실주 사례', '심사 의견', '판단 기준'],
};
export const JM = '제이엠커리어';

const showField = (k: string, v: string) => (k === '성명' ? maskName(v) || '—' : v || '—');

export function AffiliateTag() {
  return <Tag tone="secondary" sym="⧉">별도 법인 — 직접 실적으로 합산 금지</Tag>;
}
export function StaleTag({ card }: { card: ProfileCard }) {
  return isStale(card) ? <Tag tone="warning" sym="⌛">낡음 — 기준일 {card.baseDate.replace('-', '.')}</Tag> : null;
}

/** 확인됨으로 바꿀 때 증빙을 반드시 받는다 (FE-14) */
export function StatusChangeModal({ card, to, onClose }: { card: ProfileCard; to: CardStatus; onClose: () => void }) {
  const { worker } = useSession();
  const [by, setBy] = useState(worker);
  const [kind, setKind] = useState('');
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const needEvidence = to === '확인됨';
  const invalid = needEvidence ? !by.trim() || !kind.trim() || !location.trim() : !note.trim();
  const save = () => {
    setTried(true);
    if (invalid) return;
    api.changeCardStatus(card.id, to, needEvidence ? { by, kind, location } : undefined, note || undefined);
    toast(`${card.id} 상태를 "${to}"(으)로 바꿨습니다`);
    onClose();
  };
  return (
    <Modal
      title={`${card.id} → ${to}`}
      onClose={onClose}
      footer={<><button className="btn secondary" onClick={onClose}>취소</button><button className="btn" onClick={save}>상태 변경</button></>}
    >
      {needEvidence ? (
        <>
          <Notice tone="info">원본 증빙을 직접 본 경우에만 "확인됨"으로 바꿉니다. 확인한 사람과 증빙의 종류·위치를 적어 주세요.</Notice>
          <div className={`field ${tried && !by.trim() ? 'invalid' : ''}`}><label>확인한 사람</label><input className="input" value={by} onChange={(e) => setBy(e.target.value)} /></div>
          <div className={`field ${tried && !kind.trim() ? 'invalid' : ''}`}><label>증빙 종류</label><input className="input" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="예: 실적증명원, 계약서 사본, 인증서" /></div>
          <div className={`field ${tried && !location.trim() ? 'invalid' : ''}`}><label>증빙 위치</label><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="예: 공유드라이브/실적/2025" /></div>
          {tried && invalid && <span className="error-text">증빙 정보(확인한 사람, 종류, 위치)를 모두 적어야 "확인됨"으로 바뀝니다.</span>}
        </>
      ) : (
        <div className={`field ${tried && invalid ? 'invalid' : ''}`}>
          <label>이유 (필수)</label>
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={to === '사용 금지' ? '예: 증빙과 수치가 다름, 법인 불일치' : '예: 증빙 재확인 필요'} />
          {tried && invalid && <span className="error-text">이유를 적어야 상태가 바뀝니다.</span>}
        </div>
      )}
    </Modal>
  );
}

/** 이 카드를 쓰는 입찰의 강점·페이지 (FE-14: 사용 금지 시 경고 확인용) */
function UsedBy({ cardId }: { cardId: string }) {
  const r = useBidList();
  if (r.status !== 'ready') return null;
  const uses = r.data.flatMap((v) => {
    const st = (v.data.strengths ?? []).filter((s) => s.cardIds.includes(cardId)).map((s) => `강점 ${s.id}`);
    const pg = (v.data.pages ?? []).filter((p) => p.cardIds.includes(cardId) || p.body.some((b) => b.cardIds.includes(cardId))).map((p) => p.id);
    return st.length || pg.length ? [{ bid: v.bid, st, pg }] : [];
  });
  if (!uses.length) return <p className="muted">이 카드를 쓰는 입찰이 없습니다.</p>;
  return (
    <ul style={{ margin: 0, paddingLeft: 18 }}>
      {uses.map((u) => (
        <li key={u.bid.id}>
          <Link to={`/bids/${u.bid.id}/2?tab=strengths`}>{u.bid.name}</Link>
          <div className="small muted">{[...u.st, ...(u.pg.length ? [`페이지 ${u.pg.join(', ')}`] : [])].join(' · ')}</div>
        </li>
      ))}
    </ul>
  );
}

export function CardDetail({ card, onEdited }: { card: ProfileCard; onEdited?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileCard>(card);
  const [statusTo, setStatusTo] = useState<CardStatus | null>(null);
  const [tried, setTried] = useState(false);
  const fields = CARD_FIELDS[card.type];
  const entityMissing = !draft.entity.trim();
  const save = () => {
    setTried(true);
    if (card.type === '실적' && entityMissing) return;
    api.updateCard(card.id, { title: draft.title, fields: draft.fields, usage: draft.usage, baseDate: draft.baseDate, entity: draft.entity });
    setEditing(false);
    toast(`${card.id} 저장됨`);
    onEdited?.();
  };
  return (
    <div className="stack-lg">
      <div className="row">
        <span className="mono">{card.id}</span>
        <Tag tone="neutral">{card.type}</Tag>
        <CardStatusTag status={card.status} />
        <Tag tone="primary">용도: {card.usage}</Tag>
        <StaleTag card={card} />
        {isAffiliate(card) && <AffiliateTag />}
      </div>
      {card.status === '미확인' && <Notice tone="warning">미확인 카드입니다. 이 카드에 기댄 문장은 제안서 본문에 확정 표현으로 쓰지 않습니다.</Notice>}
      {card.status === '사용 금지' && <Notice tone="error">사용 금지 카드입니다. 이 카드를 쓰는 강점·페이지에 경고가 표시됩니다.</Notice>}

      {!editing ? (
        <>
          <h3>{card.title}</h3>
          <dl className="kv">
            {fields.map((f) => (
              <div key={f} style={{ display: 'contents' }}>
                <dt>{f}</dt>
                <dd>{showField(f, card.fields[f] ?? '')}</dd>
              </div>
            ))}
            <dt>수행 법인</dt><dd>{card.entity || '—'}</dd>
            <dt>기준일</dt><dd>{card.baseDate.replace('-', '.')}</dd>
            <dt>추출 출처</dt><dd>{card.source ?? '—'}</dd>
          </dl>
          <div className="row">
            <button className="btn secondary sm" onClick={() => { setDraft(card); setEditing(true); }}>편집</button>
            {card.status !== '확인됨' && <button className="btn sm" onClick={() => setStatusTo('확인됨')}>✓ 확인됨으로</button>}
            {card.status !== '사용 금지' && <button className="btn danger sm" onClick={() => setStatusTo('사용 금지')}>✕ 사용 금지로</button>}
            {card.status !== '미확인' && <button className="btn ghost sm" onClick={() => setStatusTo('미확인')}>? 미확인으로</button>}
          </div>
        </>
      ) : (
        <div className="stack">
          <div className="field"><label>제목</label><input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></div>
          {fields.map((f) => (
            <div className="field" key={f}>
              <label>{f}</label>
              <input className="input" value={draft.fields[f] ?? ''} onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, [f]: e.target.value } })} />
              {f === '성명' && <span className="hint">화면과 출력물에서는 마스킹되어 표시됩니다 (예: {maskName(draft.fields[f] || '김철수')})</span>}
            </div>
          ))}
          <div className={`field ${tried && card.type === '실적' && entityMissing ? 'invalid' : ''}`}>
            <label>수행 법인{card.type === '실적' ? ' (필수)' : ''}</label>
            <input className="input" value={draft.entity} onChange={(e) => setDraft({ ...draft, entity: e.target.value })} />
            {tried && card.type === '실적' && entityMissing && <span className="error-text">실적 카드는 수행 법인이 있어야 저장됩니다.</span>}
          </div>
          <div className="grid g2">
            <div className="field"><label>용도</label>
              <select className="select" value={draft.usage} onChange={(e) => setDraft({ ...draft, usage: e.target.value as CardUsage })}>{CARD_USAGES.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
            <div className="field"><label>기준일</label><input className="input" type="month" value={draft.baseDate} onChange={(e) => setDraft({ ...draft, baseDate: e.target.value })} /></div>
          </div>
          <div className="row"><button className="btn sm" onClick={save}>저장</button><button className="btn secondary sm" onClick={() => setEditing(false)}>취소</button></div>
        </div>
      )}

      <div className="divider" />
      <h4>증빙</h4>
      {card.evidence ? (
        <dl className="kv">
          <dt>확인한 사람</dt><dd>{card.evidence.by}</dd>
          <dt>증빙 종류</dt><dd>{card.evidence.kind}</dd>
          <dt>증빙 위치</dt><dd>{card.evidence.location}</dd>
          <dt>확인 시각</dt><dd>{fmt(card.evidence.at)}</dd>
        </dl>
      ) : <p className="muted">등록된 증빙이 없습니다.</p>}
      <h4>상태 변경 이력</h4>
      {card.history.length ? (
        <table className="table">
          <thead><tr><th>언제</th><th>누가</th><th>변경</th><th>증빙·이유</th></tr></thead>
          <tbody>
            {[...card.history].reverse().map((h, i) => (
              <tr key={i}><td className="nowrap">{fmt(h.at)}</td><td>{h.by}</td><td className="nowrap">{h.from} → {h.to}</td><td>{h.evidence ?? h.note ?? '—'}</td></tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">이력이 없습니다.</p>}
      <h4>이 카드를 쓰는 곳</h4>
      <UsedBy cardId={card.id} />
      {statusTo && <StatusChangeModal card={card} to={statusTo} onClose={() => setStatusTo(null)} />}
    </div>
  );
}

/** URL의 ?card=ID로 어디서든 카드 상세를 옆에 연다 (FE-06) */
export function CardDrawerHost() {
  const [sp, setSp] = useSearchParams();
  const id = sp.get('card');
  const cards = useCards();
  const card = cards.find((c) => c.id === id);
  const close = () => {
    const n = new URLSearchParams(sp);
    n.delete('card');
    setSp(n);
  };
  return (
    <Drawer title="근거 카드 상세" onClose={close} extra={card && <Link className="btn secondary sm" to={`/profile?tab=cards&card=${card.id}`}>프로필에서 보기</Link>}>
      {card ? <CardDetail key={card.id + card.status} card={card} /> : <Notice tone="error">카드 {id}를 프로필에서 찾을 수 없습니다.</Notice>}
    </Drawer>
  );
}
