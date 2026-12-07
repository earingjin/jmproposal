import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CardStatus, CheckStatus, EvalVerdict, PageNo, PageStatus, ReqType, Resource, RuleCheckResult, StageStatus } from '../types';
import { DATA_SOURCE } from '../data/api';
import jmLogo from '../assets/jm-logo.png';

/* ───────── 06 아이콘 시스템: 2px 라인 아이콘 ───────── */
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  briefcase: 'M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18',
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  chart: 'M5 20v-6M10 20V10M15 20V6M20 20V3',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  plus: 'M12 5v14M5 12h14',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
} as const;
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** 01 브랜드 심볼: 공식 로고 원본(docs/제이엠커리어_로고.png → src/assets/jm-logo.png) */
export function BrandMark({ size = 32 }: { size?: number }) {
  return <img src={jmLogo} width={size} height={size} alt="" aria-hidden style={{ objectFit: 'contain', display: 'block' }} />;
}

/** 07 그래픽 스타일 머리 영역 */
export function PageHero({ eyebrow, title, desc, actions }: { eyebrow?: string; title: ReactNode; desc?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="hero">
      <div className="grow">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

/* ───────── 상태 표시: 색 + 기호 + 글자 (FE-00: 색만으로 구분하지 않는다) ───────── */
type Tone = 'success' | 'info' | 'warning' | 'error' | 'neutral' | 'primary' | 'secondary' | 'tertiary';
export function Tag({ tone, sym, children, title }: { tone: Tone; sym?: string; children: ReactNode; title?: string }) {
  return (
    <span className={`tag ${tone}`} title={title}>
      {sym && <span className="sym" aria-hidden>{sym}</span>}
      {children}
    </span>
  );
}

export const CardStatusTag = ({ status }: { status: CardStatus | '없음' }) =>
  status === '확인됨' ? <Tag tone="success" sym="✓">확인됨</Tag>
  : status === '미확인' ? <Tag tone="warning" sym="?">미확인</Tag>
  : status === '사용 금지' ? <Tag tone="error" sym="✕">사용 금지</Tag>
  : <Tag tone="error" sym="!">카드 없음</Tag>;

export const VerdictTag = ({ v }: { v: EvalVerdict }) =>
  v === '고득점 가능' ? <Tag tone="success" sym="▲">고득점 가능</Tag>
  : v === '집중 보완' ? <Tag tone="info" sym="◆">집중 보완</Tag>
  : v === '감점 위험' ? <Tag tone="error" sym="▼">감점 위험</Tag>
  : <Tag tone="warning" sym="?">확인 필요</Tag>;

export const EligTag = ({ v }: { v: '충족' | '확인 필요' | '미충족' }) =>
  v === '충족' ? <Tag tone="success" sym="✓">충족</Tag> : v === '미충족' ? <Tag tone="error" sym="✕">미충족</Tag> : <Tag tone="warning" sym="?">확인 필요</Tag>;

export const StageTag = ({ s }: { s: StageStatus }) =>
  s === '완료' ? <Tag tone="success" sym="✓">완료</Tag>
  : s === '진행 중' ? <Tag tone="primary" sym="▶">진행 중</Tag>
  : s === '실패' ? <Tag tone="error" sym="✕">실패</Tag>
  : <Tag tone="neutral" sym="…">대기</Tag>;

export const ReqTypeTag = ({ t }: { t: ReqType }) =>
  t === '필수' ? <Tag tone="error" sym="●">필수</Tag> : t === '목표' ? <Tag tone="info" sym="◎">목표</Tag> : <Tag tone="secondary" sym="☆">우대</Tag>;

export const CheckStatusTag = ({ s }: { s: CheckStatus }) =>
  s === '미해결' ? <Tag tone="warning" sym="?">미해결</Tag>
  : s === '확인 완료' ? <Tag tone="success" sym="✓">확인 완료</Tag>
  : s === '값 입력' ? <Tag tone="success" sym="✎">값 입력</Tag>
  : <Tag tone="neutral" sym="–">사용 안 함</Tag>;

export const PageStatusTag = ({ s }: { s: PageStatus }) =>
  s === '작성됨' ? <Tag tone="success" sym="✓">작성됨</Tag>
  : s === '헤드라인만' ? <Tag tone="neutral" sym="—">헤드라인만</Tag>
  : s === '작성 불가' ? <Tag tone="error" sym="✕">작성 불가 — 연결 누락</Tag>
  : <Tag tone="warning" sym="↻">다시 작성 필요</Tag>;

export const RuleTag = ({ v }: { v: RuleCheckResult['verdict'] }) =>
  v === '통과' ? <Tag tone="success" sym="✓">통과</Tag> : v === '위반' ? <Tag tone="error" sym="✕">위반</Tag> : <Tag tone="warning" sym="∅">기준값 없음 — 검사 못 함</Tag>;

export const GateTag = ({ s }: { s: '대기' | '판단 필요' | '결정됨' }) =>
  s === '결정됨' ? <Tag tone="success" sym="✓">결정됨</Tag> : s === '판단 필요' ? <Tag tone="tertiary" sym="!">판단 필요</Tag> : <Tag tone="neutral" sym="…">대기</Tag>;

export const InterpTag = () => <Tag tone="secondary" sym="◇">해석</Tag>;
export const FactTag = () => <Tag tone="neutral" sym="▣">사실(원문 추출)</Tag>;

/** "미추출" — 빈칸이나 추정값 대신 (FE-00, FE-04) */
export const Missing = ({ why }: { why?: string }) => (
  <span className="missing" title={why ?? '원문에서 찾지 못했습니다'}>미추출</span>
);
export const Val = ({ v, why }: { v: ReactNode | null | undefined; why?: string }) => (v === null || v === undefined || v === '' ? <Missing why={why} /> : <>{v}</>);

/* ───────── 원문 쪽수 + 인용 (FE-04) ───────── */
export function PageRef({ page, quote, source = 'RFP' }: { page: PageNo; quote?: string; source?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  if (page === null) return <Missing why="원문 쪽수를 찾지 못했습니다" />;
  return (
    <span className="pref" ref={ref}>
      <button type="button" className="pref-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {source === 'RFP' ? '' : `${source} `}p.{page}
      </button>
      {open && (
        <span className="pref-pop" role="dialog">
          <strong>{source} 원문 p.{page}</strong>
          <blockquote>{quote ?? (DATA_SOURCE === 'sample' ? '(이 항목의 인용문은 백엔드 연결 후 문서 추출 결과에서 표시됩니다. A단계에서는 쪽수만 제공합니다.)' : '(인용문 없음 — 원문 쪽수로 확인하세요.)')}</blockquote>
        </span>
      )}
    </span>
  );
}

/* ───────── 상태 화면 4종 ───────── */
export function Loading({ label = '불러오는 중…' }: { label?: string }) {
  return (
    <div className="state-box">
      <div className="spinner" />
      <span className="muted">{label}</span>
    </div>
  );
}
export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="state-box">
      <div className="state-icon error" aria-hidden>⚠</div>
      <h3>오류가 발생했습니다</h3>
      <p className="next">{error}</p>
      {retry && <button className="btn secondary" onClick={retry}>다시 시도</button>}
    </div>
  );
}
export function Empty({ title = '아직 결과가 없습니다', next, action }: { title?: string; next: ReactNode; action?: ReactNode }) {
  return (
    <div className="state-box">
      <div className="state-icon" aria-hidden>○</div>
      <h3>{title}</h3>
      <p className="next">다음에 할 일: {next}</p>
      {action}
    </div>
  );
}
export function Async<T>({ r, children }: { r: Resource<T>; children: (data: T) => ReactNode }) {
  if (r.status === 'loading') return <Loading />;
  if (r.status === 'error') return <ErrorState error={r.error} retry={r.retry} />;
  return <>{children(r.data)}</>;
}

/* ───────── 틀 ───────── */
export function Section({ title, sub, actions, children, id, flush }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string; flush?: boolean }) {
  return (
    <section className="card section" id={id}>
      <div className="section-head">
        <h3>{title}</h3>
        {sub && <span className="muted small">{sub}</span>}
        {actions && <div className="actions">{actions}</div>}
      </div>
      {flush ? children : <div className="card-body">{children}</div>}
    </section>
  );
}

export function Notice({ tone = 'info', sym, children }: { tone?: 'info' | 'warning' | 'error' | 'success' | 'neutral'; sym?: string; children: ReactNode }) {
  const s = sym ?? { info: 'ℹ', warning: '!', error: '✕', success: '✓', neutral: '·' }[tone];
  return (
    <div className={`notice ${tone}`}>
      <span className="notice-sym" aria-hidden>{s}</span>
      <div className="grow">{children}</div>
    </div>
  );
}

export const SampleBadge = () => (DATA_SOURCE === 'sample' ? <span className="sample-badge" title="A단계: 화면은 예시 데이터로 동작합니다">예시 데이터</span> : null);

export function Modal({ title, children, onClose, footer }: { title: ReactNode; children: ReactNode; onClose: () => void; footer?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal>
        <div className="modal-head"><h2>{title}</h2></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, children, onClose, extra }: { title: ReactNode; children: ReactNode; onClose: () => void; extra?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal>
        <div className="drawer-head">
          <h2 className="grow">{title}</h2>
          {extra}
          <button className="btn ghost sm" onClick={onClose} aria-label="닫기">닫기 ✕</button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}

/** 이유를 반드시 받는 판단 입력 (FE-13: 이유 없이 저장 불가) */
export function ReasonModal({
  title, description, options, initial, onSave, onClose, saveLabel = '저장',
}: {
  title: string;
  description?: ReactNode;
  options?: string[];
  initial?: string;
  onSave: (choice: string, reason: string) => void;
  onClose: () => void;
  saveLabel?: string;
}) {
  const [choice, setChoice] = useState(initial ?? options?.[0] ?? '');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const invalid = !reason.trim();
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn secondary" onClick={onClose}>취소</button>
          <button className="btn" onClick={() => { setTried(true); if (!invalid) onSave(choice, reason.trim()); }}>{saveLabel}</button>
        </>
      }
    >
      {description}
      {options && (
        <div className="field">
          <label>판단</label>
          <div className="row">
            {options.map((o) => (
              <label key={o} className="row" style={{ gap: 4, cursor: 'pointer' }}>
                <input type="radio" checked={choice === o} onChange={() => setChoice(o)} /> {o}
              </label>
            ))}
          </div>
        </div>
      )}
      <div className={`field ${tried && invalid ? 'invalid' : ''}`}>
        <label htmlFor="reason">이유 (필수)</label>
        <textarea id="reason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="왜 이렇게 판단했는지 적어 주세요" autoFocus />
        {tried && invalid && <span className="error-text">이유를 적어야 저장됩니다.</span>}
      </div>
    </Modal>
  );
}

/* ───────── 근거 카드 칩: 누르면 카드 상세가 옆에 열린다 ───────── */
export function useOpenCard() {
  const [sp, setSp] = useSearchParams();
  return (id: string) => {
    const n = new URLSearchParams(sp);
    n.set('card', id);
    setSp(n);
  };
}
export function CardChip({ id, status, excluded, affiliate }: { id: string; status: CardStatus | '없음'; excluded?: boolean; affiliate?: boolean }) {
  const open = useOpenCard();
  const sym = status === '확인됨' ? '✓' : status === '미확인' ? '?' : '✕';
  return (
    <button
      type="button"
      className={`chip status-${status.replace(' ', '')}`}
      onClick={() => open(id)}
      title={`${id} — ${status}${excluded ? ' · G2 제외' : ''}${affiliate ? ' · 관계사(별도 법인)' : ''}`}
    >
      <span aria-hidden>{sym}</span>
      {id}
      <span className="muted">{status === '확인됨' ? '확인됨' : status}</span>
      {excluded && <span style={{ color: 'var(--error-700)' }}>· 제외</span>}
      {affiliate && <span style={{ color: 'var(--secondary-700)' }}>· 관계사</span>}
    </button>
  );
}

/* ───────── 토스트 ───────── */
let toastFn: ((m: string) => void) | null = null;
export const toast = (m: string) => toastFn?.(m);
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    toastFn = (m) => {
      setMsg(m);
      window.setTimeout(() => setMsg(null), 2600);
    };
    return () => { toastFn = null; };
  }, []);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
