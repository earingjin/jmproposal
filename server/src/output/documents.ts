/**
 * 문서 출력 (BE-10) — 편집 가능한 DOCX·PPTX·CSV를 6_out/에 만든다. 외부로 보내지 않는다.
 * - 내부 메모(확인 필요·작성 지시·검토 의견)는 넣지 않는다(P3).
 * - 인력 성명은 가린다(BE-13).
 * - 제안서 DOCX는 제안서 1쪽 = Word 1쪽(가로 A4, 쪽마다 새 페이지). 조견표의 쪽 번호는 실제 쪽 번호다.
 * - 제안서 PPTX는 회사 템플릿(슬라이드 마스터: 상단 브랜드 띠, 로고, 바닥글, 쪽 번호)을 쓰고,
 *   페이지의 시각 자료를 유형(추진 체계도·로드맵·지표표·조직도·절차·비교표·핵심 요약)마다 다른 도형 배치로 그린다.
 *   모든 글자는 편집 가능한 글상자·도형·표로 넣는다(그림으로 넣지 않는다).
 */
import fs from 'node:fs';
import path from 'node:path';
import { AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, LineRuleType, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } from 'docx';
import PptxGenJS from 'pptxgenjs';
import type { Bid, BidData, DraftPage, EvalItem, PageVisual, ProfileCard } from '../../../web/src/types';
import { SERVER_ROOT } from '../config';
import { knownNames, maskNames } from '../security/protect';

const FONT = 'Malgun Gothic';
/** 디자인 토큰 (web/src/styles.css :root와 같은 값) */
const C = {
  primary: '1F38BF',
  p50: 'EEF1FC',
  p100: 'DDE3F8',
  p200: 'BAC5F1',
  p300: '8E9FE7',
  p400: '4A63D6',
  p600: '1A30A6',
  p700: '172A8F',
  p800: '13226F',
  p900: '0E1A52',
  ink: '1F2937',
  muted: '6B7280',
  line: 'D1D5DB',
  zebra: 'F7F8FD',
  red: 'C00000',
  white: 'FFFFFF',
};
const PRIMARY = C.primary;
/** 단계(흐름) 색: 앞에서 뒤로 짙어진다 */
const STEP = [C.p300, C.p400, C.primary, C.p600, C.p700, C.p800];
const COMPANY = '㈜제이엠커리어';

export type Flag = '후보본' | '추천안 기준';
export function bannerText(flags: Flag[], openChecks: number, pendingGates: string[]) {
  return flags
    .map((f) => (f === '후보본' ? `후보본 — 미결 판단 ${pendingGates.length ? pendingGates.join('·') : '없음'}, 미해결 확인 ${openChecks}건` : '추천안 기준 초안 (G3 미선택)'))
    .join(' · ');
}

/** 페이지 번호: 출력 순서 그대로 1쪽부터 */
export function pageNumbers(pages: DraftPage[]): Map<string, number> {
  return new Map(pages.map((p, i) => [p.id, i + 1]));
}
export function tocRows(d: BidData, pages: DraftPage[]) {
  const nums = pageNumbers(pages);
  const items = d.rfp?.evalItems ?? [];
  return (d.outline ?? []).map((o) => {
    const e = items.find((x) => x.id === o.evalId) as EvalItem;
    const ns = pages.filter((p) => p.evalId === o.evalId).map((p) => nums.get(p.id)!);
    return { evalId: o.evalId, name: e?.name ?? o.evalId, points: e?.points ?? 0, criteria: e?.criteria ?? [], from: Math.min(...ns), to: Math.max(...ns), pageIds: pages.filter((p) => p.evalId === o.evalId).map((p) => p.id) };
  });
}

/** 페이지 머리의 평가항목 표시: "과업수행능력 · 15점" */
function evalLabel(d: BidData, p: DraftPage) {
  const e = d.rfp?.evalItems.find((x) => x.id === p.evalId);
  return e ? `${e.name} · ${e.points}점` : '';
}

/** 시각 자료의 성명 가림 */
function maskVisual(v: PageVisual, m: (t: string) => string): PageVisual {
  return {
    ...v,
    title: m(v.title),
    items: v.items.map((i) => ({ label: m(i.label), detail: m(i.detail) })),
    table: v.table ? { head: v.table.head.map(m), rows: v.table.rows.map((r) => r.map(m)) } : null,
  };
}

/* ═══════════════════════ DOCX ═══════════════════════ */
/*
 * 제안서 1쪽 = Word 1쪽을 지키려고 쪽마다 높이를 어림해 들어가는 가장 큰 글자 크기를 고른다.
 * 어림이 맞도록 줄 간격은 고정값(글자 크기 × 1.4)으로 쓴다. 맑은 고딕의 "배수" 줄 간격은 예상보다 훨씬 높다.
 */
const TW = 1440; // 1인치 = 1440 twip
const DOC_W = 16838; // A4 가로 폭 (twip)
const DOC_H = 11906;
const DOC_M = { top: 1080, bottom: 900, left: 1000, right: 1000, header: 560, footer: 450 };
const TEXT_W = (DOC_W - DOC_M.left - DOC_M.right) / TW; // 본문 폭 (인치)
/** 본문에 쓸 수 있는 높이. 어림이 어긋나도 넘치지 않게 6% 남긴다 */
const PAGE_BUDGET = ((DOC_H - DOC_M.top - DOC_M.bottom) / TW) * 0.94;
const LH = 1.4; // 줄 높이 = 글자 크기 × 1.4
const exact = (pt: number) => ({ line: Math.round(pt * LH * 20), lineRule: LineRuleType.EXACT });
const lineIn = (pt: number) => (pt * LH) / 72;
/** 폭(인치)에 들어가는 줄 수. 한글 글자 폭 ≈ 1em 으로 넉넉하게 어림한다 */
const linesOf = (t: string, widthIn: number, pt: number) => {
  const per = Math.max(4, Math.floor(widthIn / ((pt / 72) * 1.0)));
  return t.split('\n').reduce((a, x) => a + Math.max(1, Math.ceil(x.length / per)), 0);
};

const run = (text: string, o: { bold?: boolean; size?: number; color?: string } = {}) => new TextRun({ text, font: FONT, size: o.size ?? 22, bold: o.bold, color: o.color });

/** 표 모델 — 만드는 쪽과 높이 어림이 같은 모델을 쓴다 */
type GCell = { text: string; w: number; bold?: boolean; fill?: string; color?: string; center?: boolean; span?: number };
type Grid = GCell[][];
const CELL_PAD = { v: 50, h: 90 }; // twip

const gridTable = (g: Grid, pt: number) =>
  new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: g.map(
      (r, ri) =>
        new TableRow({
          tableHeader: ri === 0 && r.length > 1 && r.every((c) => c.bold),
          cantSplit: true,
          children: r.map(
            (c) =>
              new TableCell({
                children: c.text.split('\n').map((t, i) => new Paragraph({ alignment: c.center ? AlignmentType.CENTER : undefined, spacing: { before: 0, after: 0, ...exact(pt) }, children: [run(t, { bold: c.bold && i === 0, size: Math.round(pt * 2), color: c.color })] })),
                shading: c.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: c.fill } : undefined,
                width: { size: c.w, type: WidthType.PERCENTAGE },
                columnSpan: c.span,
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: CELL_PAD.v, bottom: CELL_PAD.v, left: CELL_PAD.h, right: CELL_PAD.h },
              }),
          ),
        }),
    ),
  });
const gridHeight = (g: Grid, pt: number) =>
  g.reduce((a, r) => a + Math.max(...r.map((c) => linesOf(c.text, (TEXT_W * c.w) / 100 - (CELL_PAD.h * 2) / TW - 0.04, pt))) * lineIn(pt) + (CELL_PAD.v * 2) / TW + 0.02, 0);

/** 시각 자료 → 표 모델 (도식은 표로 펼친다: 위 칸이 상위, 아래 칸이 하위·순서) */
function visualGrid(v: PageVisual): Grid {
  const W = (n: number) => Math.floor(100 / Math.max(1, n));
  if (v.table) {
    const n = v.table.head.length;
    const ws = n >= 3 ? [22, ...Array(n - 1).fill(Math.floor(78 / (n - 1)))] : Array(n).fill(W(n));
    return [
      v.table.head.map((h, i) => ({ text: h, w: ws[i], bold: true, fill: PRIMARY, color: C.white, center: true })),
      ...v.table.rows.map((r, ri) => r.map((c, i) => ({ text: c, w: ws[i], bold: i === 0, fill: ri % 2 ? C.zebra : undefined }))),
    ];
  }
  const items = v.items;
  if (v.layout === '핵심 요약') return items.map((it) => [{ text: it.label, w: 25, bold: true, fill: C.p50 }, { text: it.detail, w: 75 }]);
  if (v.layout === '추진 체계도' || v.layout === '조직도') {
    const top = v.layout === '조직도' ? items[0] : { label: v.title, detail: '' };
    const kids = v.layout === '조직도' ? items.slice(1) : items;
    const n = Math.max(1, kids.length);
    return [
      [{ text: top.detail ? `${top.label}\n${top.detail}` : top.label, w: 100, span: n, bold: true, fill: PRIMARY, color: C.white, center: true }],
      kids.map((k) => ({ text: k.label, w: W(n), bold: true, fill: C.p100, center: true })),
      kids.map((k) => ({ text: k.detail, w: W(n) })),
    ];
  }
  // 로드맵·절차: 가로 흐름
  const n = items.length;
  return [
    items.map((it, i) => ({ text: v.layout === '절차' ? `${i + 1}. ${it.label}` : it.label, w: W(n), bold: true, fill: STEP[Math.min(i, STEP.length - 1)], color: C.white, center: true })),
    items.map((it) => ({ text: it.detail, w: W(n) })),
  ];
}

/** 쪽 하나의 글자 크기: 본문 f, 머리 h, 표 s */
type Sizes = { f: number; h: number; s: number };
const SIZE_STEPS: Sizes[] = [
  { f: 10.5, h: 15, s: 9.5 },
  { f: 10, h: 15, s: 9 },
  { f: 9.5, h: 14, s: 9 },
  { f: 9, h: 13, s: 8.5 },
  { f: 8.5, h: 13, s: 8 },
  { f: 8, h: 12, s: 7.5 },
  { f: 7.5, h: 12, s: 7 },
];
const BULLET_INDENT = 0.5; // 글머리표 들여쓰기 (인치)

function pageHeight(headline: string, body: string[], grid: Grid | null, z: Sizes) {
  let h = lineIn(9) + 40 / TW; // 평가항목 표시
  h += linesOf(headline, TEXT_W, z.h) * lineIn(z.h) + 120 / TW + 0.08; // 헤드라인 + 밑줄
  h += body.reduce((a, t) => a + linesOf(t, TEXT_W - BULLET_INDENT, z.f) * lineIn(z.f) + 60 / TW, 0);
  if (grid) h += 120 / TW + 60 / TW + lineIn(z.f) + gridHeight(grid, z.s); // 제목 + 표
  return h;
}

function header(bid: Bid, banner: string) {
  return new Header({
    children: [
      new Paragraph({
        spacing: exact(8),
        children: [run(`${COMPANY}  |  ${bid.name}`, { size: 16, color: '666666' }), ...(banner ? [run(`   [${banner}]`, { size: 16, bold: true, color: C.red })] : [])],
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: PRIMARY, space: 2 } },
      }),
    ],
  });
}
const footer = () => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18 })] })] });

/** 사업제안서 DOCX: 조견표 1쪽 + 본문 페이지 (본문 → 시각 자료). 제안서 1쪽 = Word 1쪽 */
export async function proposalDocx(bid: Bid, d: BidData, pages: DraftPage[], cards: ProfileCard[], banner: string): Promise<Buffer> {
  const names = knownNames(cards);
  const m = (t: string) => maskNames(t, names);
  const toc = tocRows(d, pages);
  const children: (Paragraph | Table)[] = [];
  pages.forEach((p, i) => {
    const headline = m(p.headline);
    const body = p.body.map((b) => m(b.text));
    const v = p.visual ? maskVisual(p.visual, m) : null;
    const grid =
      p.kind === '조견표'
        ? [
            ['평가항목', '배점', '평가 기준', '제안서 쪽'].map((h, k) => ({ text: h, w: [22, 8, 55, 15][k], bold: true, fill: PRIMARY, color: C.white, center: true })),
            ...toc.map((r, ri) => [r.name, String(r.points), r.criteria.join(' / '), r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`].map((t, k) => ({ text: t, w: [22, 8, 55, 15][k], bold: k === 0, center: k === 1 || k === 3, fill: ri % 2 ? C.zebra : undefined }))),
          ]
        : v
          ? visualGrid(v)
          : null;
    const z = SIZE_STEPS.find((x) => pageHeight(headline, body, p.kind === '조견표' ? null : grid, x) <= PAGE_BUDGET) ?? SIZE_STEPS[SIZE_STEPS.length - 1];
    const label = evalLabel(d, p);
    children.push(new Paragraph({ pageBreakBefore: i > 0, spacing: { before: 0, after: 40, ...exact(9) }, children: [run(label || ' ', { size: 18, bold: true, color: C.p400 })] }));
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 0, after: 120, ...exact(z.h) },
        keepNext: true,
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: C.p200, space: 4 } },
        children: [run(headline, { bold: true, size: z.h * 2, color: C.p900 })],
      }),
    );
    if (p.kind === '조견표') {
      children.push(gridTable(grid!, 10));
      return;
    }
    if (!body.length) {
      children.push(new Paragraph({ children: [run('(본문 미작성)', { color: '999999' })] }));
      return;
    }
    for (const t of body) children.push(new Paragraph({ spacing: { before: 0, after: 60, ...exact(z.f) }, bullet: { level: 0 }, children: [run(t, { size: z.f * 2 })] }));
    if (v && grid) {
      children.push(new Paragraph({ spacing: { before: 120, after: 60, ...exact(z.f) }, keepNext: true, children: [run(`■ ${v.title}`, { bold: true, size: z.f * 2, color: PRIMARY })] }));
      children.push(gridTable(grid, z.s));
    }
  });
  const doc = new Document({
    creator: `${COMPANY} 제안 지원 솔루션`,
    title: bid.name,
    styles: { default: { document: { run: { font: FONT } } } },
    sections: [
      {
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: DOC_H, height: DOC_W }, margin: DOC_M } },
        headers: { default: header(bid, banner) },
        footers: { default: footer() },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** 일반 문서용 표 (전략 결정서·모의 평가서·발표 원고) */
const table = (head: string[], rows: string[][]) => {
  const n = Math.max(1, head.length);
  const w = Math.floor(100 / n);
  return gridTable([head.map((h) => ({ text: h, w, bold: true, fill: 'E8ECFA' })), ...rows.map((r) => r.map((c) => ({ text: c, w })))], 10);
};

/* ═══════════════════════ PPTX ═══════════════════════ */
const SW = 11.69; // A4 가로
const MX = 0.45; // 좌우 여백
const CW = SW - MX * 2; // 내용 폭
const BODY_TOP = 1.72;
const BODY_BOTTOM = 7.62;

const logoPath = () => {
  const p = path.resolve(SERVER_ROOT, '..', 'web', 'src', 'assets', 'jm-logo.png');
  return fs.existsSync(p) ? p : null;
};

/** 한글 글자 폭 ≈ 1em 으로 줄 수를 어림한다 (글자 크기를 고르는 데만 쓴다) */
function textHeight(paras: string[], fontPt: number, width: number) {
  const perLine = Math.max(8, Math.floor((width - 0.3) / ((fontPt / 72) * 0.95)));
  const lines = paras.reduce((a, t) => a + Math.max(1, Math.ceil(t.length / perLine)), 0);
  return lines * ((fontPt * 1.4) / 72) + paras.length * (6 / 72) + 0.15;
}

type Slide = ReturnType<PptxGenJS['addSlide']>;
type Box = { x: number; y: number; w: number; h: number };

function drawVisual(pptx: PptxGenJS, s: Slide, v: PageVisual, b: Box) {
  const SH = pptx.ShapeType;
  s.addShape(SH.rect, { x: b.x, y: b.y + 0.06, w: 0.07, h: 0.24, fill: { color: PRIMARY }, line: { color: PRIMARY } });
  s.addText(v.title, { x: b.x + 0.14, y: b.y, w: b.w - 0.2, h: 0.36, fontFace: FONT, fontSize: 12, bold: true, color: C.p900, valign: 'middle', margin: 0 });
  const y0 = b.y + 0.46;
  const H = b.y + b.h - y0;
  /** 상자(w×h)에 설명 글이 모두 들어가는 가장 큰 글자 크기 (모든 상자에 같은 크기) */
  const fitFont = (texts: string[], w: number, h: number, extra = 0) =>
    [12, 11.5, 11, 10.5, 10, 9.5, 9, 8.5].find((f) => texts.every((t) => textHeight([t], f, w + 0.2) + extra <= h)) ?? 8.5;

  if (v.table) {
    const n = v.table.head.length;
    const first = n >= 3 ? 0.22 : 0.4;
    const colW = [CW * first, ...Array(n - 1).fill((CW * (1 - first)) / (n - 1))].map((w) => (w * b.w) / CW);
    const rowH = Math.min(0.55, H / (v.table.rows.length + 1));
    const tf = rowH >= 0.5 ? 11 : rowH >= 0.42 ? 10 : 9;
    s.addTable(
      [
        v.table.head.map((h) => ({ text: h, options: { bold: true, color: C.white, fill: { color: PRIMARY }, align: 'center' as const } })),
        ...v.table.rows.map((r, ri) => r.map((c, ci) => ({ text: c, options: { bold: ci === 0, color: ci === 0 ? C.p900 : C.ink, fill: { color: ri % 2 ? C.zebra : C.white } } }))),
      ],
      { x: b.x, y: y0, w: b.w, colW, rowH, fontFace: FONT, fontSize: tf, valign: 'middle', margin: [3, 6, 3, 6], border: { type: 'solid', color: C.p200, pt: 0.75 } },
    );
    return;
  }

  const items = v.items;
  if (v.layout === '로드맵' || v.layout === '절차') {
    const n = items.length;
    const gap = 0.08;
    const w = (b.w - gap * (n - 1)) / n;
    const ty = y0 + 0.65;
    const df = fitFont(items.map((it) => it.detail), w - 0.1, y0 + H - ty - 0.1, v.layout === '절차' ? 0.32 : 0);
    items.forEach((it, i) => {
      const x = b.x + i * (w + gap);
      const color = STEP[Math.min(i, STEP.length - 1)];
      if (v.layout === '로드맵') {
        s.addText(it.label, { shape: i === 0 ? SH.homePlate : SH.chevron, x, y: y0, w: w + (i < n - 1 ? 0.12 : 0), h: 0.55, fill: { color }, line: { color }, fontFace: FONT, fontSize: 11, bold: true, color: C.white, align: 'center', valign: 'middle' });
      } else {
        s.addText(String(i + 1), { shape: SH.ellipse, x: x + w / 2 - 0.24, y: y0, w: 0.48, h: 0.48, fill: { color }, line: { color }, fontFace: FONT, fontSize: 13, bold: true, color: C.white, align: 'center', valign: 'middle' });
        if (i < n - 1) s.addShape(SH.line, { x: x + w / 2 + 0.3, y: y0 + 0.24, w: w + gap - 0.6, h: 0, line: { color: C.p300, width: 1.5, endArrowType: 'triangle' } });
      }
      s.addShape(SH.roundRect, { x, y: ty, w, h: y0 + H - ty, fill: { color: C.p50 }, line: { color: C.p100 }, rectRadius: 0.06 });
      s.addText(
        [
          ...(v.layout === '절차' ? [{ text: it.label, options: { bold: true, color: C.p900, fontSize: df + 1.5, breakLine: true } }] : []),
          { text: it.detail, options: { color: C.ink, fontSize: df } },
        ],
        { x: x + 0.05, y: ty + 0.05, w: w - 0.1, h: y0 + H - ty - 0.1, fontFace: FONT, valign: 'top', paraSpaceAfter: 4, fit: 'shrink' },
      );
    });
    return;
  }

  if (v.layout === '추진 체계도' || v.layout === '조직도') {
    const top = v.layout === '조직도' ? items[0] : { label: v.title, detail: '' };
    const kids = v.layout === '조직도' ? items.slice(1) : items;
    const n = Math.max(1, kids.length);
    const hubW = Math.min(4.2, b.w * 0.45);
    const hubH = top.detail ? 0.66 : 0.5;
    const hubX = b.x + (b.w - hubW) / 2;
    s.addText(
      [{ text: top.label, options: { bold: true, fontSize: 12, breakLine: !!top.detail } }, ...(top.detail ? [{ text: top.detail, options: { fontSize: 9 } }] : [])],
      { shape: SH.roundRect, x: hubX, y: y0, w: hubW, h: hubH, fill: { color: PRIMARY }, line: { color: PRIMARY }, rectRadius: 0.08, fontFace: FONT, color: C.white, align: 'center', valign: 'middle' },
    );
    const busY = y0 + hubH + 0.22;
    const gap = 0.12;
    const w = (b.w - gap * (n - 1)) / n;
    const kidY = busY + 0.22;
    const df = fitFont(kids.map((k) => k.detail), w - 0.1, y0 + H - kidY - 0.42 - 0.1);
    s.addShape(SH.line, { x: b.x + (b.w) / 2, y: y0 + hubH, w: 0, h: 0.22, line: { color: C.p300, width: 1.5 } });
    if (n > 1) s.addShape(SH.line, { x: b.x + w / 2, y: busY, w: b.w - w, h: 0, line: { color: C.p300, width: 1.5 } });
    kids.forEach((k, i) => {
      const x = b.x + i * (w + gap);
      s.addShape(SH.line, { x: x + w / 2, y: busY, w: 0, h: 0.22, line: { color: C.p300, width: 1.5 } });
      s.addText(k.label, { shape: SH.rect, x, y: kidY, w, h: 0.42, fill: { color: C.p100 }, line: { color: C.p200 }, fontFace: FONT, fontSize: 10.5, bold: true, color: C.p900, align: 'center', valign: 'middle' });
      s.addText(k.detail, { shape: SH.rect, x, y: kidY + 0.42, w, h: y0 + H - kidY - 0.42, fill: { color: C.white }, line: { color: C.p200 }, fontFace: FONT, fontSize: df, color: C.ink, valign: 'top', margin: 5, fit: 'shrink' });
    });
    return;
  }

  // 핵심 요약: 카드 (4개 이하 한 줄, 그 이상 두 줄)
  const n = items.length;
  const cols = n <= 4 ? n : Math.ceil(n / 2);
  const rows = Math.ceil(n / cols);
  const gap = 0.14;
  const w = (b.w - gap * (cols - 1)) / cols;
  const h = (H - gap * (rows - 1)) / rows;
  const df = fitFont(items.map((it) => it.detail), w - 0.16, h - 0.2, 0.32);
  items.forEach((it, i) => {
    const x = b.x + (i % cols) * (w + gap);
    const y = y0 + Math.floor(i / cols) * (h + gap);
    s.addShape(SH.rect, { x, y, w, h, fill: { color: C.p50 }, line: { color: C.p100 } });
    s.addShape(SH.rect, { x, y, w, h: 0.07, fill: { color: STEP[Math.min(i + 1, STEP.length - 1)] }, line: { color: STEP[Math.min(i + 1, STEP.length - 1)] } });
    s.addText(
      [
        { text: it.label, options: { bold: true, color: C.p900, fontSize: 11.5, breakLine: true } },
        { text: it.detail, options: { color: C.ink, fontSize: df } },
      ],
      { x: x + 0.08, y: y + 0.14, w: w - 0.16, h: h - 0.2, fontFace: FONT, valign: 'top', paraSpaceAfter: 5, fit: 'shrink' },
    );
  });
}

/** 사업제안서 PPTX: 페이지 1장 = 슬라이드 1장 (회사 템플릿 + 본문 + 시각 자료) */
export async function proposalPptx(bid: Bid, d: BidData, pages: DraftPage[], cards: ProfileCard[], banner: string): Promise<Buffer> {
  const names = knownNames(cards);
  const m = (t: string) => maskNames(t, names);
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'A4L', width: SW, height: 8.27 });
  pptx.layout = 'A4L';
  pptx.title = bid.name;
  pptx.company = COMPANY;
  const SH = pptx.ShapeType;
  const logo = logoPath();
  pptx.defineSlideMaster({
    title: 'JM_PROPOSAL',
    background: { color: C.white },
    objects: [
      { rect: { x: 0, y: 0, w: SW, h: 0.09, fill: { color: PRIMARY } } },
      { rect: { x: 0, y: 0.09, w: 2.2, h: 0.04, fill: { color: C.p300 } } },
      ...(logo ? [{ image: { x: SW - MX - 0.4, y: 0.26, w: 0.4, h: 0.39, path: logo } }] : []),
      { line: { x: MX, y: 7.8, w: CW, h: 0, line: { color: C.p100, width: 1 } } },
      { text: { text: `${COMPANY}  |  ${bid.name}`, options: { x: MX, y: 7.84, w: 8.5, h: 0.3, fontFace: FONT, fontSize: 8.5, color: C.muted, margin: 0 } } },
    ],
    slideNumber: { x: SW - MX - 0.6, y: 7.84, w: 0.6, h: 0.3, fontFace: FONT, fontSize: 9, color: C.p400, align: 'right' },
  });

  const toc = tocRows(d, pages);
  for (const p of pages) {
    const s = pptx.addSlide({ masterName: 'JM_PROPOSAL' });
    const label = evalLabel(d, p);
    if (label) s.addText(label, { x: MX, y: 0.26, w: 5, h: 0.3, fontFace: FONT, fontSize: 10, bold: true, color: C.p400, margin: 0 });
    if (banner) s.addText(`[${banner}]`, { x: 5.3, y: 0.26, w: SW - MX - 0.55 - 5.3, h: 0.3, fontFace: FONT, fontSize: 8.5, color: C.red, bold: true, align: 'right', margin: 0 });
    s.addText(m(p.headline), { x: MX, y: 0.6, w: CW - 0.5, h: 0.9, fontFace: FONT, fontSize: p.headline.length > 60 ? 18 : 21, bold: true, color: C.p900, valign: 'middle', margin: 0, fit: 'shrink' });
    s.addShape(SH.rect, { x: MX, y: 1.52, w: 0.7, h: 0.05, fill: { color: PRIMARY }, line: { color: PRIMARY } });

    if (p.kind === '조견표') {
      s.addTable(
        [
          ['평가항목', '배점', '평가 기준', '제안서 쪽'].map((h) => ({ text: h, options: { bold: true, color: C.white, fill: { color: PRIMARY }, align: 'center' as const } })),
          ...toc.map((r, ri) => [r.name, String(r.points), r.criteria.join(' / '), r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`].map((t, ci) => ({ text: t, options: { bold: ci === 0, align: (ci === 1 || ci === 3 ? 'center' : 'left') as 'center' | 'left', fill: { color: ri % 2 ? C.zebra : C.white } } }))),
        ],
        { x: MX, y: BODY_TOP, w: CW, colW: [2.4, 0.8, CW - 2.4 - 0.8 - 1.2, 1.2], fontFace: FONT, fontSize: 10.5, valign: 'middle', margin: [4, 6, 4, 6], border: { type: 'solid', color: C.p200, pt: 0.75 } },
      );
      continue;
    }
    if (!p.body.length) {
      s.addText('(본문 미작성)', { x: MX, y: BODY_TOP, w: CW, h: 0.4, fontFace: FONT, fontSize: 12, color: '999999' });
      continue;
    }
    const texts = p.body.map((b) => m(b.text));
    const avail = BODY_BOTTOM - BODY_TOP;
    const minVisual = p.visual ? (p.visual.table ? 0.5 + 0.36 * (p.visual.table.rows.length + 1) : 2.5) : 0;
    // 본문이 들어갈 가장 큰 글자 크기를 고른다
    const font = [12, 11.5, 11, 10.5, 10, 9.5, 9].find((f) => textHeight(texts, f, CW) <= avail - minVisual - (p.visual ? 0.15 : 0)) ?? 9;
    const th = Math.min(avail - (p.visual ? minVisual + 0.15 : 0), textHeight(texts, font, CW));
    s.addText(
      texts.map((t) => ({ text: t, options: { bullet: { indent: 14 }, breakLine: true } })),
      { x: MX, y: BODY_TOP, w: CW, h: p.visual ? th : avail, fontFace: FONT, fontSize: font, color: C.ink, valign: 'top', paraSpaceAfter: 6, lineSpacingMultiple: 1.15, margin: [0, 4, 0, 0] },
    );
    if (p.visual) {
      const vy = BODY_TOP + th + 0.15;
      drawVisual(pptx, s, maskVisual(p.visual, m), { x: MX, y: vy, w: CW, h: BODY_BOTTOM - vy });
    }
  }
  return (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
}

/** 일반 문서(전략 결정서·모의 평가서·발표 원고) */
export async function simpleDocx(title: string, banner: string, blocks: ({ h: string } | { p: string } | { table: { head: string[]; rows: string[][] } })[], cards: ProfileCard[]): Promise<Buffer> {
  const names = knownNames(cards);
  const m = (t: string) => maskNames(t, names);
  const children: (Paragraph | Table)[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [run(m(title), { bold: true, size: 32, color: PRIMARY })] })];
  if (banner) children.push(new Paragraph({ children: [run(`[${banner}]`, { bold: true, color: C.red })] }));
  for (const b of blocks) {
    if ('h' in b) children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240 }, children: [run(m(b.h), { bold: true, size: 26 })] }));
    else if ('p' in b) children.push(new Paragraph({ spacing: { after: 100 }, children: [run(m(b.p))] }));
    else children.push(table(b.table.head, b.table.rows.map((r) => r.map(m))));
  }
  const doc = new Document({ creator: `${COMPANY} 제안 지원 솔루션`, title, sections: [{ footers: { default: footer() }, children }] });
  return Packer.toBuffer(doc);
}

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const toCsv = (rows: unknown[][], cards: ProfileCard[]) => {
  const names = knownNames(cards);
  return '﻿' + rows.map((r) => r.map((c) => csvCell(typeof c === 'string' ? maskNames(c, names) : c)).join(',')).join('\r\n');
};
