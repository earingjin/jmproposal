import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { BidView } from '../data/api';
import { fmt } from '../data/derive';
import { gateStates } from '../data/pipeline';
import type { Gate } from '../types';
import { GATES } from '../types';
import { Drawer, Empty, GateTag, Notice, Tag } from './ui';

/** 판단하러 가는 곳 */
const GATE_LINK: Record<Gate, string> = { G1: '2?tab=fit', G2: '2?tab=strengths', G3: '3?tab=strategy', G4: '4?tab=g4', G5: '4?tab=g5' };

/** FE-13 결정 기록: 지우지 않고 더하기만 한다 */
export default function DecisionsPanel({ view, onClose }: { view: BidView; onClose: () => void }) {
  const [gate, setGate] = useState<Gate | '전체'>('전체');
  const gs = gateStates(view.stages, view.data.decisions);
  const list = [...view.data.decisions].sort((a, b) => a.at.localeCompare(b.at)).filter((d) => gate === '전체' || d.gate === gate);
  return (
    <Drawer title="결정 기록 (G1~G5)" onClose={onClose}>
      <div className="stack-lg">
        <Notice tone="warning" sym="⚖">이 기록은 <strong>사내 공식 결재를 대체하지 않음</strong>. 판단을 바꾸면 이전 기록은 지우지 않고 새 기록을 더합니다.</Notice>
        <table className="table">
          <thead><tr><th>판단</th><th>시점</th><th>상태</th><th></th></tr></thead>
          <tbody>
            {GATES.map((g) => (
              <tr key={g.gate}>
                <td><strong>{g.gate}</strong> {g.name}</td>
                <td className="small muted">{['', '', '② 뒤', '③ 뒤', '④ 뒤', '', '⑥ 중', '⑦ 뒤'][g.stage]}</td>
                <td><GateTag s={gs[g.gate]} /></td>
                <td><Link className="btn ghost sm" to={`/bids/${view.bid.id}/${GATE_LINK[g.gate]}`} onClick={onClose}>판단하러 가기</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          {(['전체', 'G1', 'G2', 'G3', 'G4', 'G5'] as const).map((g) => (
            <button key={g} className={`btn sm ${gate === g ? '' : 'secondary'}`} onClick={() => setGate(g)}>{g}</button>
          ))}
          <span className="small muted" style={{ marginLeft: 'auto' }}>시간순 {list.length}건</span>
        </div>
        {list.length === 0 ? (
          <Empty title="아직 기록된 결정이 없습니다" next="각 화면의 판단 지점(G1~G5)에서 판단과 이유를 입력하면 여기에 쌓입니다." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>결정</th><th>누가</th><th>언제</th><th>어느 판</th><th>무엇을</th><th>왜</th></tr></thead>
              <tbody>
                {list.map((d, i) => (
                  <tr key={d.id}>
                    <td className="muted">{i + 1}</td>
                    <td><Tag tone="primary">{d.gate}</Tag></td>
                    <td className="nowrap">{d.who}</td>
                    <td className="nowrap">{fmt(d.at)}</td>
                    <td className="nowrap small">{d.version}</td>
                    <td><strong>{d.what}</strong></td>
                    <td>
                      {d.why}
                      {d.openIssues && (
                        <div className="small" style={{ marginTop: 6 }}>
                          <strong>그 시점의 미해결 문제 {d.openIssues.length}건</strong>
                          <ul style={{ margin: '2px 0 0', paddingLeft: 16 }}>{d.openIssues.map((x) => <li key={x}>{x}</li>)}</ul>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Drawer>
  );
}
