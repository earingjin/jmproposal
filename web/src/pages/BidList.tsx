import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useBidList, useCards } from '../data/api';
import { fmt, openSummary } from '../data/derive';
import { currentStage } from '../data/pipeline';
import { STAGES } from '../types';
import { Async, Empty, Icon, Modal, PageHero, Section, StageTag, Tag } from '../components/ui';

const CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥', '⑦'];
export const circled = (n: number) => CIRCLED[n] ?? String(n);

export function deadlineInfo(deadline: string | null) {
  if (!deadline) return { kind: 'none' as const, days: null };
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const [y, m, d] = deadline.slice(0, 10).split('-').map(Number);
  const days = Math.round((new Date(y, m - 1, d).getTime() - today) / 86400000);
  return { kind: days < 0 ? ('past' as const) : days <= 7 ? ('soon' as const) : ('ok' as const), days };
}
export function DeadlineTag({ deadline }: { deadline: string | null }) {
  const i = deadlineInfo(deadline);
  if (i.kind === 'past') return <Tag tone="error" sym="✕">마감 지남</Tag>;
  if (i.kind === 'soon') return <Tag tone="tertiary" sym="⏰">{i.days === 0 ? '오늘 마감' : `D-${i.days} 임박`}</Tag>;
  return null;
}

function NewBidModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [deadline, setDeadline] = useState('');
  const [tried, setTried] = useState(false);
  const create = async () => {
    setTried(true);
    if (!name.trim()) return;
    const id = await api.createBid(name.trim(), client.trim(), deadline);
    nav(`/bids/${id}/1`);
  };
  return (
    <Modal title="새 입찰" onClose={onClose} footer={<><button className="btn secondary" onClick={onClose}>취소</button><button className="btn" onClick={create}>만들기</button></>}>
      <div className={`field ${tried && !name.trim() ? 'invalid' : ''}`}>
        <label htmlFor="bid-name">입찰명 (필수)</label>
        <input id="bid-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 2027 관광일자리센터 및 취업지원서비스 운영 대행" autoFocus onKeyDown={(e) => e.key === 'Enter' && create()} />
        {tried && !name.trim() && <span className="error-text">입찰명을 적어 주세요.</span>}
      </div>
      <div className="field"><label htmlFor="bid-client">발주기관</label><input id="bid-client" className="input" value={client} onChange={(e) => setClient(e.target.value)} /></div>
      <div className="field"><label htmlFor="bid-deadline">제출 마감일</label><input id="bid-deadline" className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /><span className="hint">비워 두면 입찰공고문에서 추출합니다(백엔드 연결 후).</span></div>
      <p className="muted small">새 입찰은 다른 입찰과 데이터가 섞이지 않습니다. 만들면 화면 1(자료 등록)이 빈 상태로 열립니다.</p>
    </Modal>
  );
}

export default function BidList() {
  const r = useBidList();
  const cards = useCards();
  const nav = useNavigate();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHero
        eyebrow="BID PIPELINE"
        title="입찰 목록"
        desc="입찰 1건이 한 줄입니다. 줄을 누르면 입찰 작업 공간이 열립니다."
        actions={<button className="btn lg" onClick={() => setCreating(true)}><Icon name="plus" />새 입찰</button>}
      />
      <Section title="입찰" flush sub={r.status === 'ready' ? `${r.data.length}건` : undefined}>
        <Async r={r}>
          {(views) =>
            views.length === 0 ? (
              <Empty title="아직 입찰이 없습니다" next={'"새 입찰"을 눌러 입찰을 만들고 RFP를 등록하세요.'} action={<button className="btn" onClick={() => setCreating(true)}>+ 새 입찰</button>} />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>사업명</th><th>발주기관</th><th>제출 마감일</th><th>현재 단계</th><th className="num">미결 판단</th><th className="num">확인 필요</th><th>생성일</th>
                    </tr>
                  </thead>
                  <tbody>
                    {views.map((v) => {
                      const cur = currentStage(v.stages);
                      const sum = openSummary(v.bid, v.data, v.stages, cards);
                      const dl = deadlineInfo(v.bid.deadline);
                      return (
                        <tr
                          key={v.bid.id}
                          className="clickable"
                          onClick={() => nav(`/bids/${v.bid.id}/1`)}
                          style={dl.kind === 'past' ? { opacity: 0.75 } : dl.kind === 'soon' ? { boxShadow: 'inset 4px 0 0 var(--tertiary)' } : undefined}
                        >
                          <td>
                            <a href={`#/bids/${v.bid.id}/1`} onClick={(e) => e.preventDefault()} style={{ fontWeight: 700 }}>{v.bid.name}</a>
                            {v.bid.isSample && <div className="small muted">예시 입찰</div>}
                          </td>
                          <td>{v.bid.client ?? <span className="muted">—</span>}</td>
                          <td className="nowrap">
                            <div>{v.bid.deadline ? fmt(v.bid.deadline) : <span className="missing">미입력</span>}</div>
                            <DeadlineTag deadline={v.bid.deadline} />
                          </td>
                          <td className="nowrap">
                            {cur.no === 0 ? <StageTag s="대기" /> : (
                              <div className="row" style={{ gap: 6 }}>
                                <strong>{circled(cur.no)} {STAGES[cur.no - 1].name}</strong>
                                <StageTag s={cur.status as '완료'} />
                              </div>
                            )}
                          </td>
                          <td className="num">{sum.pendingGates.length ? <Tag tone="tertiary" sym="!">{sum.pendingGates.length}건</Tag> : '0건'}<div className="small muted">{sum.pendingGates.join(' ')}</div></td>
                          <td className="num">{sum.openChecks.length ? <Tag tone="warning" sym="?">{sum.openChecks.length}건</Tag> : '0건'}</td>
                          <td className="nowrap muted">{fmt(v.bid.createdAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          }
        </Async>
      </Section>
      {creating && <NewBidModal onClose={() => setCreating(false)} />}
    </>
  );
}
