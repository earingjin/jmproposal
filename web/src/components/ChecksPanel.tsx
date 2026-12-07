import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BidView } from '../data/api';
import { api, useCards } from '../data/api';
import { cardIndex, fmt } from '../data/derive';
import { checksCsv, download } from '../data/exporters';
import type { CheckItem, CheckKind } from '../types';
import { CardChip, CheckStatusTag, Drawer, Empty, Notice, Tag, toast } from './ui';

const KINDS: CheckKind[] = ['실적', '인력', '가격', '협력', '수치 불일치', '기타'];

function ValueInput({ c, bidId }: { c: CheckItem; bidId: string }) {
  const [v, setV] = useState('');
  return (
    <div className="row" style={{ marginTop: 6 }}>
      <input className="input" style={{ maxWidth: 220, height: 28, padding: '2px 8px' }} value={v} onChange={(e) => setV(e.target.value)} placeholder="확인한 값" aria-label={`${c.id} 값`} />
      <button className="btn sm" disabled={!v.trim()} onClick={() => api.resolveCheck(bidId, c.id, '값 입력', v.trim())}>값 입력</button>
    </div>
  );
}

/** FE-12: 어느 화면에서든 같은 목록을 연다 */
export default function ChecksPanel({ view, onClose }: { view: BidView; onClose: () => void }) {
  const [kind, setKind] = useState<CheckKind | '전체'>('전체');
  const [showResolved, setShowResolved] = useState(true);
  const cards = cardIndex(useCards());
  const nav = useNavigate();
  const all = view.data.checks;
  const open = all.filter((c) => c.status === '미해결');
  const list = all.filter((c) => (kind === '전체' || c.kind === kind) && (showResolved || c.status === '미해결'));
  const goPage = (pid: string) => nav(`/bids/${view.bid.id}/3?tab=pages&page=${pid}`);
  return (
    <Drawer
      title={<>확인 필요 목록 <Tag tone={open.length ? 'warning' : 'success'} sym={open.length ? '?' : '✓'}>미해결 {open.length}건</Tag></>}
      onClose={onClose}
      extra={<button className="btn secondary sm" onClick={() => { download(`확인_필요_목록_${view.bid.name}.csv`, checksCsv(all), 'text/csv'); toast(`${all.length}건을 파일로 내보냈습니다`); }}>파일로 내보내기 ({all.length}건)</button>}
    >
      <div className="stack-lg">
        <Notice tone="neutral">사람이 확인·입력해야 할 것입니다. 해결하면 관련 본문의 표시가 "다시 쓰기 가능"으로 바뀝니다.</Notice>
        <div className="row">
          {(['전체', ...KINDS] as const).map((k) => (
            <button key={k} className={`btn sm ${kind === k ? '' : 'secondary'}`} onClick={() => setKind(k)}>
              {k} {k === '전체' ? all.length : all.filter((c) => c.kind === k).length}
            </button>
          ))}
          <label className="row small" style={{ marginLeft: 'auto', gap: 4 }}><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> 해결된 항목도 보기</label>
        </div>
        {list.length === 0 ? <Empty title="해당하는 항목이 없습니다" next="다른 종류를 고르거나 '해결된 항목도 보기'를 켜세요." /> : (
          <div className="stack">
            {list.map((c) => (
              <div key={c.id} className="fact" data-check={c.id} style={c.status !== '미해결' ? { opacity: 0.75 } : undefined}>
                <div className="row">
                  <span className="mono">{c.id}</span>
                  <Tag tone="neutral">{c.kind}</Tag>
                  <CheckStatusTag s={c.status} />
                  {c.value && <span className="small">값: <strong>{c.value}</strong></span>}
                </div>
                <p style={{ margin: '6px 0 2px' }}><strong>{c.content}</strong></p>
                <p className="small muted">왜: {c.reason}</p>
                <div className="row" style={{ marginTop: 6 }}>
                  {c.cardIds.map((id) => <CardChip key={id} id={id} status={cards.get(id)?.status ?? '없음'} />)}
                  {c.pageIds.map((p) => <button key={p} className="chip" onClick={() => goPage(p)}>페이지 {p} →</button>)}
                </div>
                {c.status === '미해결' ? (
                  <>
                    <div className="row" style={{ marginTop: 8 }}>
                      <button className="btn sm" onClick={() => api.resolveCheck(view.bid.id, c.id, '확인 완료')}>✓ 확인 완료</button>
                      <button className="btn secondary sm" onClick={() => api.resolveCheck(view.bid.id, c.id, '사용 안 함')}>사용 안 함</button>
                    </div>
                    <ValueInput c={c} bidId={view.bid.id} />
                  </>
                ) : (
                  <div className="row small muted" style={{ marginTop: 6 }}>
                    {c.resolvedBy} · {fmt(c.resolvedAt)}
                    <button className="linkbtn small" onClick={() => api.resolveCheck(view.bid.id, c.id, '미해결')}>미해결로 되돌리기</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
}
