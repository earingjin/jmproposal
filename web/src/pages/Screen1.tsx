import { useRef, useState } from 'react';
import type { BidView } from '../data/api';
import { api, DATA_SOURCE, useSession } from '../data/api';
import { fmt } from '../data/derive';
import type { HumanInput, SourceCategory, SourceFile, SourceKind } from '../types';
import { Empty, Modal, Notice, Section, Tag, toast } from '../components/ui';

const KINDS: Record<SourceCategory, SourceKind[]> = {
  필수: ['RFP'],
  권장: ['입찰공고문', '과업지시서', '평가표', '질의응답 회신'],
  선택: ['과거 제안서', '평가 결과', '발주기관 공개자료'],
};
/** 권장 자료가 없을 때 정확도가 떨어지는 것 (FE-02) */
const IMPACT: Record<string, string> = {
  입찰공고문: '제출 마감일·참가자격·발표 일정 추출 (지금은 "미추출"로 남음)',
  과업지시서: '요구사항 분해(요구 ID)의 정확도',
  평가표: '평가항목 세부 기준과 배점 구조의 정확도 → 모의 평가 정확도',
  '질의응답 회신': '질의응답으로 바뀐 조건(분량, 인력 기준 등) 반영',
};
const ACCEPT = '.pdf,.hwp,.hwpx,.docx,.doc,.pptx,.xlsx';
const ext = (n: string) => (n.split('.').pop() ?? '').toUpperCase();
const isHwp = (f: SourceFile) => f.format === 'HWP' || f.format === 'HWPX';
const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);

function UploadZone({ bidId, category }: { bidId: string; category: SourceCategory }) {
  const [kind, setKind] = useState<SourceKind>(KINDS[category][0]);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) void api.addSource(bidId, { fileName: f.name, category, kind, format: ext(f.name), size: f.size }, f);
    toast(`${files.length}개 파일을 등록했습니다`);
  };
  const desc = { 필수: 'RFP(제안요청서)', 권장: '입찰공고문, 과업지시서, 평가표, 질의응답 회신', 선택: '과거 제안서, 평가 결과, 발주기관 공개자료' }[category];
  return (
    <div
      className={`dz ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
    >
      <div className="row">
        <Tag tone={category === '필수' ? 'error' : category === '권장' ? 'info' : 'neutral'} sym={category === '필수' ? '●' : category === '권장' ? '◎' : '○'}>{category}</Tag>
        <strong>{desc}</strong>
      </div>
      <div className="row">
        {category !== '필수' && (
          <select className="select" style={{ width: 160 }} value={kind} onChange={(e) => setKind(e.target.value as SourceKind)} aria-label={`${category} 자료 종류`}>
            {KINDS[category].map((k) => <option key={k}>{k}</option>)}
          </select>
        )}
        <button className="btn secondary" onClick={() => input.current?.click()}>파일 선택</button>
        <span className="muted small">또는 여기로 끌어다 놓기 · PDF 우선</span>
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} data-testid={`upload-${category}`} />
      </div>
    </div>
  );
}

function HumanInputBox({ view, field, placeholder }: { view: BidView; field: HumanInput['field']; placeholder: string }) {
  const cur = view.data.humanInputs.find((h) => h.field === field);
  const [text, setText] = useState(cur?.content ?? '');
  return (
    <div className="field">
      <label htmlFor={`hi-${field}`}>{field === '현장 경험' ? '현장 경험' : '발주기관에 대한 판단'}</label>
      <textarea
        id={`hi-${field}`}
        className="textarea"
        style={{ minHeight: 110 }}
        value={text}
        placeholder={placeholder}
        onChange={(e) => { setText(e.target.value); api.setHumanInput(view.bid.id, field, e.target.value); }}
      />
      <span className="hint">{cur ? `저장됨 · ${cur.author} · ${fmt(cur.writtenAt)}` : '입력하면 바로 저장됩니다. ④ 전략 단계에 반영됩니다.'}</span>
    </div>
  );
}

export default function Screen1({ view }: { view: BidView }) {
  const { scenario } = useSession();
  const [delTarget, setDelTarget] = useState<SourceFile | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [confirmRerun, setConfirmRerun] = useState(false);
  const d = view.data;
  const files = d.sources;
  const rfps = files.filter((f) => f.kind === 'RFP');
  const rfpPdf = rfps.some((f) => !isHwp(f));
  const hwpOnlyKinds = [...new Set(files.filter(isHwp).map((f) => f.kind))].filter((k) => !files.some((f) => f.kind === k && !isHwp(f)));
  const missingRecommended = KINDS['권장'].filter((k) => !files.some((f) => f.kind === k));
  const running = view.running;
  const hasResults = view.stages.some((s) => s.status === '완료' || s.status === '실패');

  const start = () => {
    if (!rfps.length) return setStartError('RFP가 필요합니다. "필수" 칸에 RFP(제안요청서)를 먼저 등록하세요.');
    if (!rfpPdf) return setStartError('RFP가 HWP 파일뿐입니다. HWP는 직접 추출하지 않으니 PDF 변환본을 함께 올려 주세요.');
    setStartError(null);
    if (hasResults) return setConfirmRerun(true);
    go();
  };
  const go = () => {
    api.startRun(view.bid.id, 1);
    setConfirmRerun(false);
    toast('제안을 시작했습니다. ①부터 ⑦까지 이어서 진행됩니다.');
  };

  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 380px', alignItems: 'start' }}>
      <div>
        <Section title="자료 등록" sub="RFP 1개만 있어도 시작할 수 있습니다">
          <div className="stack-lg">
            <Notice tone="info" sym="ⓘ">
              <strong>개인정보·가격 원본이 든 파일도 등록할 수 있습니다.</strong> 주민등록번호·전화번호·이메일은 AI로 보낼 때 가리고, 가격제안서(산출내역서) 원본은 AI로 보내지 않습니다. 파일 원본은 이 서버에만 보관됩니다.
            </Notice>
            <UploadZone bidId={view.bid.id} category="필수" />
            <UploadZone bidId={view.bid.id} category="권장" />
            <UploadZone bidId={view.bid.id} category="선택" />
            {hwpOnlyKinds.length > 0 && (
              <Notice tone="warning">
                <strong>HWP 파일만 있는 자료: {hwpOnlyKinds.join(', ')}</strong> — HWP는 직접 추출하지 않습니다. 같은 자료의 <strong>PDF 변환본을 함께 올려 주세요.</strong>
              </Notice>
            )}
          </div>
        </Section>

        <Section title="등록한 자료" sub={`${files.length}건`} flush>
          {files.length === 0 ? (
            <Empty next="위 칸에 RFP(PDF)를 올리세요. 권장 자료를 함께 올리면 분석 정확도가 올라갑니다." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>파일명</th><th>구분</th><th>종류</th><th>형식</th><th className="num">크기</th><th>등록 시각</th><th></th></tr></thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.id}>
                      <td style={{ wordBreak: 'break-all' }}>{f.fileName}{isHwp(f) && !files.some((x) => x.kind === f.kind && !isHwp(x)) && <div><Tag tone="warning" sym="!">PDF 변환본 필요</Tag></div>}</td>
                      <td><Tag tone={f.category === '필수' ? 'error' : f.category === '권장' ? 'info' : 'neutral'}>{f.category}</Tag></td>
                      <td className="nowrap">{f.kind}</td>
                      <td>{f.format}</td>
                      <td className="num">{size(f.size)}</td>
                      <td className="nowrap">{fmt(f.registeredAt)}</td>
                      <td><button className="btn danger sm" onClick={() => setDelTarget(f)}>삭제</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="권장 자료 점검" sub={missingRecommended.length ? `${missingRecommended.length}종 없음` : '모두 있음'}>
          {missingRecommended.length === 0 ? (
            <Notice tone="success">권장 자료 4종이 모두 등록되었습니다.</Notice>
          ) : (
            <table className="table">
              <thead><tr><th>없는 자료</th><th>없으면 정확도가 떨어지는 것</th></tr></thead>
              <tbody>
                {missingRecommended.map((k) => (
                  <tr key={k}><td className="nowrap"><Tag tone="warning" sym="∅">{k} 없음</Tag></td><td>{IMPACT[k]}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="사람의 입력" sub="현장 경험과 발주기관에 대한 판단은 AI가 알 수 없는 정보입니다">
          <div className="grid g2">
            <HumanInputBox view={view} field="현장 경험" placeholder="예: 작년 운영 중 관광기업 인사담당자들이 상반기 채용을 1~2월에 확정한다고 했다" />
            <HumanInputBox view={view} field="발주기관 판단" placeholder="예: 담당 부서가 신규 지표 산식에 민감하다. 수치 오기에 엄격하다" />
          </div>
        </Section>
      </div>

      <aside style={{ position: 'sticky', top: 120 }}>
        <Section title="제안 시작">
          <div className="stack">
            <p>RFP를 입력하면 ① RFP 분석부터 ⑦ 출력까지 <strong>멈추지 않고</strong> 이어서 진행합니다. 판단(G1~G4)이 필요한 곳은 진행 표시줄에 "판단 필요"로 표시되고, 판단은 진행 중이든 끝난 뒤든 할 수 있습니다.</p>
            <dl className="kv small">
              <dt>RFP</dt><dd>{rfps.length ? (rfpPdf ? <Tag tone="success" sym="✓">등록됨</Tag> : <Tag tone="warning" sym="!">HWP만 있음</Tag>) : <Tag tone="error" sym="✕">없음</Tag>}</dd>
              <dt>권장 자료</dt><dd>{4 - missingRecommended.length}/4종</dd>
              <dt>선택 자료</dt><dd>{files.filter((f) => f.category === '선택').length}건</dd>
            </dl>
            {startError && <Notice tone="error">{startError}</Notice>}
            <button className="btn lg" onClick={start} disabled={running}>{running ? '진행 중…' : hasResults ? '↻ 처음부터 다시 실행' : '▶ 제안 시작'}</button>
            {scenario.failStage4 && <span className="small" style={{ color: 'var(--error-700)' }}>시나리오: 다음 실행에서 ④가 실패합니다.</span>}
            <p className="muted small">{DATA_SOURCE === 'sample' ? 'A단계에서는 진행을 시간 지연(단계당 약 2.5초)으로 흉내 냅니다. 진행 중 새로 고침해도 진행 상태가 유지됩니다.' : '①~⑦ 전체는 10~20분쯤 걸립니다. 진행 중 새로 고침하거나 화면을 닫아도 서버에서 계속 진행됩니다.'}</p>
          </div>
        </Section>
      </aside>

      {delTarget && (
        <Modal
          title="자료를 삭제할까요?"
          onClose={() => setDelTarget(null)}
          footer={<><button className="btn secondary" onClick={() => setDelTarget(null)}>취소</button><button className="btn danger" onClick={() => { api.removeSource(view.bid.id, delTarget.id); setDelTarget(null); toast('삭제했습니다'); }}>삭제</button></>}
        >
          <p><strong>{delTarget.fileName}</strong>을(를) 이 입찰의 자료 목록에서 삭제합니다.</p>
          <p className="muted small">이미 진행된 분석 결과는 바뀌지 않습니다. 다시 실행하면 남은 자료로 분석합니다.</p>
        </Modal>
      )}
      {confirmRerun && (
        <Modal
          title="처음부터 다시 실행할까요?"
          onClose={() => setConfirmRerun(false)}
          footer={<><button className="btn secondary" onClick={() => setConfirmRerun(false)}>취소</button><button className="btn" onClick={go}>다시 실행</button></>}
        >
          <p>①부터 ⑦까지 다시 진행합니다. 판단 기록(G1~G5)과 확인 필요 목록은 지워지지 않습니다.</p>
        </Modal>
      )}
    </div>
  );
}
