/**
 * HTTP API — 화면(web/src/data/api.ts)이 쓰는 조회·쓰기를 그대로 제공한다. 응답 모양은 8절 계약(web/src/types.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { CardStatus, CheckStatus, Commitment, EvidenceDecision, Gate, HumanInput, Paragraph, SourceCategory, SourceFile, SourceKind, WinTheme } from '../../web/src/types';
import { config } from './config';
import { bidPath } from './store/fsStore';
import * as bids from './store/bids';
import { F } from './store/bids';
import * as profile from './store/profile';
import { extractFile } from './extract/extract';
import type { Extraction } from './extract/extract';
import { isPriceFile, piiWarnings } from './security/protect';
import { isRunning, startRun, stageStatus } from './engine/orchestrator';
import { affectedPages, rewritePages } from './engine/stage5_draft';
import { decideWeakness, reevaluate, reviewSource, runRuleChecks } from './engine/stage6_eval';
import { runStage7 } from './engine/stage7_output';
import { extractCardCandidates } from './engine/profileExtract';
import { HttpError, nowIso, sha256, shortId } from './util';

export const app = new Hono();

app.use('/api/*', cors({ origin: (o) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o ?? '') ? o : null) }));

app.onError((e, c) => {
  if (e instanceof HttpError) return c.json({ error: e.message, code: e.code }, e.status as 400);
  console.error(e);
  return c.json({ error: e.message }, 500);
});

const body = async <T>(c: { req: { json: () => Promise<unknown> } }): Promise<T> => {
  try {
    return (await c.req.json()) as T;
  } catch {
    return {} as T;
  }
};
const who = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new HttpError(400, '누가 했는지(who/by)를 적어야 합니다');
  return s;
};
const notRunning = (bidId: string) => {
  if (isRunning(bidId)) throw new HttpError(409, '처리 중에는 바꿀 수 없습니다 — 실행이 끝난 뒤 다시 하세요');
};

app.get('/api/health', (c) => c.json({ ok: true, ai: config.aiProvider, model: config.aiModel, dataDir: config.dataDir, at: nowIso() }));

/* ───────── 입찰 (FE-01, BE-01) ───────── */
app.get('/api/bids', (c) => c.json(bids.listBids()));
app.post('/api/bids', async (c) => c.json(bids.createBid(await body(c)), 201));
app.get('/api/bids/:id', (c) => {
  const id = c.req.param('id');
  return c.json({ bid: bids.getBid(id), data: bids.getBidData(id), running: isRunning(id) });
});
app.get('/api/bids/:id/status', (c) => c.json(stageStatus(c.req.param('id'))));

/** 8절의 항목별 조회 */
app.get('/api/bids/:id/data/:section', (c) => {
  const id = c.req.param('id');
  const d = bids.getBidData(id);
  const sec = c.req.param('section');
  const map: Record<string, unknown> = {
    bid: bids.getBid(id),
    sources: d.sources,
    'human-inputs': d.humanInputs,
    requirements: d.rfp?.requirements ?? null,
    'eval-items': d.rfp?.evalItems ?? null,
    conditions: d.rfp?.conditions ?? null,
    intents: d.rfp?.intents ?? null,
    mismatches: d.rfp?.mismatches ?? null,
    rfp: d.rfp,
    fit: d.fit,
    strengths: d.strengths,
    'evidence-decisions': d.evidenceDecisions,
    strategies: d.strategies,
    themes: d.themes,
    outline: d.outline,
    pages: d.pages,
    notes: d.notes,
    'rule-checks': bids.getRuleChecks(id),
    'mock-eval': d.mockEval,
    weaknesses: d.weaknesses,
    commitments: d.commitments,
    deliverables: d.deliverables,
    presentation: d.presentation,
    checks: d.checks,
    decisions: d.decisions,
    'prior-approvals': d.priorApprovals,
  };
  if (!(sec in map)) throw new HttpError(404, `알 수 없는 항목: ${sec}`);
  return c.json(map[sec] ?? null);
});

/* ───────── 원본 자료 (FE-02, BE-01, BE-02, BE-13) ───────── */
const KINDS: SourceKind[] = ['RFP', '입찰공고문', '과업지시서', '평가표', '질의응답 회신', '과거 제안서', '평가 결과', '발주기관 공개자료'];
app.post('/api/bids/:id/sources', async (c) => {
  const id = c.req.param('id');
  bids.getBid(id);
  notRunning(id);
  const form = await c.req.parseBody();
  const file = form['file'];
  if (!(file instanceof File)) throw new HttpError(400, 'file이 없습니다 (multipart/form-data)');
  const kind = (String(form['kind'] ?? 'RFP') as SourceKind);
  if (!KINDS.includes(kind)) throw new HttpError(400, `알 수 없는 자료 종류: ${kind}`);
  const category = (String(form['category'] ?? (kind === 'RFP' ? '필수' : '선택')) as SourceCategory);
  const buf = Buffer.from(await file.arrayBuffer());
  const sid = `SRC-${Date.now().toString(36)}${shortId().slice(0, 2)}`;
  const ext = path.extname(file.name).toLowerCase();
  const s: SourceFile = {
    id: sid,
    fileName: file.name,
    category,
    kind,
    format: ext.replace('.', '').toUpperCase() || '기타',
    size: buf.length,
    registeredAt: nowIso(),
    sha256: sha256(buf),
    priceOriginal: form['priceOriginal'] === 'true' || isPriceFile(file.name),
  };
  const dest = bids.sourceFilePath(id, s);
  fs.writeFileSync(dest, buf);
  fs.chmodSync(dest, 0o444); // 등록 후 바꾸지 않는다
  let ex: Extraction;
  try {
    ex = await extractFile(dest, sid, file.name);
  } catch (e) {
    ex = { sourceId: sid, fileName: file.name, totalPages: 0, extractedPages: 0, pages: [], chunks: [], failed: [{ page: null, reason: (e as Error).message }] };
  }
  bids.put(id, F.extract(sid), ex, false);
  const text = ex.pages.map((p) => p.text + '\n' + p.tables.flat(2).join(' ')).join('\n');
  s.warnings = piiWarnings(text);
  if (s.priceOriginal) s.warnings.push('가격 원본으로 보입니다 — AI로 보내지 않습니다.');
  s.extraction = { totalPages: ex.totalPages, extractedPages: ex.extractedPages, failed: ex.failed };
  bids.addSourceRecord(id, s);
  return c.json(s, 201);
});
app.delete('/api/bids/:id/sources/:sid', (c) => {
  bids.removeSource(c.req.param('id'), c.req.param('sid'));
  return c.json({ ok: true });
});
app.get('/api/bids/:id/sources/:sid/extraction', (c) => {
  const ex = bids.get<Extraction | null>(c.req.param('id'), F.extract(c.req.param('sid')), null);
  if (!ex) throw new HttpError(404, '추출 결과 없음');
  return c.json(ex);
});
app.put('/api/bids/:id/human-inputs', async (c) => {
  const b = await body<{ field: HumanInput['field']; content: string; author: string }>(c);
  if (!['현장 경험', '발주기관 판단'].includes(b.field)) throw new HttpError(400, 'field는 "현장 경험" 또는 "발주기관 판단"');
  bids.setHumanInput(c.req.param('id'), b.field, b.content ?? '', who(b.author));
  return c.json({ ok: true });
});

/* ───────── 진행 (FE-03, BE-11) ───────── */
app.post('/api/bids/:id/run', async (c) => {
  const b = await body<{ fromStage?: number; only?: boolean; failAt?: number; noCache?: boolean }>(c);
  return c.json(startRun(c.req.param('id'), b), 202);
});

/* ───────── 판단 G1~G5 (BE-12) ───────── */
app.post('/api/bids/:id/decisions', async (c) => {
  const b = await body<{ gate: Gate; who: string; what: string; why: string; openIssues?: string[] }>(c);
  if (!['G1', 'G2', 'G3', 'G4', 'G5'].includes(b.gate)) throw new HttpError(400, 'gate는 G1~G5');
  if (!b.what?.trim()) throw new HttpError(400, '무엇을 결정했는지 적어야 합니다');
  return c.json(bids.appendDecision(c.req.param('id'), { ...b, who: who(b.who) }), 201);
});
app.post('/api/bids/:id/evidence-decisions', async (c) => {
  const id = c.req.param('id');
  const b = await body<{ cardIds: string[]; decision: EvidenceDecision; why: string; who: string }>(c);
  if (!['채택', '제외', '보류'].includes(b.decision)) throw new HttpError(400, 'decision은 채택 / 제외 / 보류');
  if (!b.cardIds?.length) throw new HttpError(400, 'cardIds가 없습니다');
  const by = who(b.who);
  const d = bids.appendDecision(id, { gate: 'G2', who: by, what: `${b.cardIds.join(', ')} → ${b.decision}`, why: b.why });
  const cur = bids.get<Record<string, EvidenceDecision>>(id, F.evidence, {});
  bids.put(id, F.evidence, { ...cur, ...Object.fromEntries(b.cardIds.map((x) => [x, b.decision])) });
  for (const cardId of b.cardIds) profile.recordApproval({ cardId, bidId: id, decision: b.decision, by });
  return c.json(d, 201);
});
app.post('/api/bids/:id/strategy', async (c) => {
  const id = c.req.param('id');
  notRunning(id);
  const b = await body<{ strategyId: string; why: string; who: string }>(c);
  const data = bids.getBidData(id);
  const next = data.strategies?.find((s) => s.id === b.strategyId);
  if (!next) throw new HttpError(404, `전략 없음: ${b.strategyId}`);
  const sel = bids.getSelection(id);
  const prevName = sel.selectedStrategyId ? data.strategies!.find((s) => s.id === sel.selectedStrategyId)?.name : `(미선택 — 추천안 ${data.strategies!.find((s) => s.id === sel.draftBasisStrategyId)?.name ?? ''})`;
  const decision = bids.appendDecision(id, { gate: 'G3', who: who(b.who), what: `${prevName} → ${next.name}`, why: b.why });
  bids.put(id, F.selection, { ...sel, selectedStrategyId: next.id });
  // 초안이 기준으로 삼은 전략과 다르면 영향을 받는 페이지에 "다시 작성 필요"를 표시한다
  const affected = next.id === sel.draftBasisStrategyId ? [] : affectedPages(id, sel.draftBasisStrategyId, next.id);
  for (const p of data.pages ?? []) {
    const should = affected.includes(p.id) ? `전략 변경(${data.strategies!.find((s) => s.id === sel.draftBasisStrategyId)?.name} → ${next.name})` : undefined;
    if ((p.needsRewrite ?? undefined) !== should && (should || p.needsRewrite?.startsWith('전략 변경'))) bids.writePage(id, { ...p, needsRewrite: should });
  }
  return c.json({ decision, affectedPages: affected }, 201);
});
/** 전략 변경으로 "다시 작성 필요"가 된 페이지만 새 전략으로 다시 쓴다 */
app.post('/api/bids/:id/pages/rewrite-affected', async (c) => {
  const id = c.req.param('id');
  notRunning(id);
  const pages = (bids.getPages(id, false) ?? []).filter((p) => p.needsRewrite);
  const sel = bids.getSelection(id);
  const st = bids.getBidData(id).strategies?.find((s) => s.id === sel.selectedStrategyId);
  const out = pages.length ? await rewritePages(id, pages.map((p) => p.id), `전략 변경 반영: "${st?.name}" 전략의 핵심 메시지에 맞춰 다시 쓴다`, { useCurrentThemes: true }) : [];
  bids.put(id, F.selection, { ...sel, draftBasisStrategyId: sel.selectedStrategyId ?? sel.draftBasisStrategyId });
  return c.json({ rewritten: out.map((p) => p.id) });
});
app.patch('/api/bids/:id/themes/:tid', async (c) => {
  const id = c.req.param('id');
  const patch = await body<Partial<WinTheme>>(c);
  const all = bids.get<Record<string, WinTheme[]>>(id, F.themes, {});
  const sel = bids.getSelection(id);
  const key = sel.selectedStrategyId ?? sel.draftBasisStrategyId ?? '';
  if (!all[key]?.some((t) => t.id === c.req.param('tid'))) throw new HttpError(404, '핵심 메시지 없음');
  all[key] = all[key].map((t) => (t.id === c.req.param('tid') ? { ...t, ...patch, id: t.id } : t));
  bids.put(id, F.themes, all);
  return c.json(all[key]);
});

/* ───────── 페이지 (FE-09, BE-07, BE-12) ───────── */
app.put('/api/bids/:id/pages/:pid', async (c) => {
  const id = c.req.param('id');
  notRunning(id);
  const b = await body<{ headline?: string; body?: Paragraph[]; reason?: string }>(c);
  return c.json(bids.savePage(id, c.req.param('pid'), { headline: b.headline, body: b.body }, b.reason ?? '직접 수정'));
});
app.post('/api/bids/:id/pages/:pid/revert', (c) => {
  notRunning(c.req.param('id'));
  return c.json(bids.revertPage(c.req.param('id'), c.req.param('pid')));
});
app.post('/api/bids/:id/pages/:pid/rewrite', async (c) => {
  const id = c.req.param('id');
  notRunning(id);
  const b = await body<{ instruction: string }>(c);
  if (!b.instruction?.trim()) throw new HttpError(400, '수정 지시를 적어야 합니다');
  const [p] = await rewritePages(id, [c.req.param('pid')], b.instruction);
  if (!p) throw new HttpError(404, '다시 쓸 수 있는 페이지가 아닙니다');
  return c.json(p);
});

/* ───────── 검수 (FE-10, BE-08, BE-09) ───────── */
app.post('/api/bids/:id/rule-checks', (c) => c.json(runRuleChecks(c.req.param('id'))));
app.post('/api/bids/:id/weaknesses/:wid/decision', async (c) => {
  const b = await body<{ decision: '채택' | '수정' | '기각'; reason: string; who: string; modifiedDirection?: string }>(c);
  decideWeakness(c.req.param('id'), c.req.param('wid'), b.decision, b.reason, who(b.who), b.modifiedDirection);
  return c.json({ ok: true });
});
app.post('/api/bids/:id/reevaluate', async (c) => {
  notRunning(c.req.param('id'));
  return c.json(await reevaluate(c.req.param('id')));
});
app.post('/api/bids/:id/sources/:sid/review', async (c) => c.json(await reviewSource(c.req.param('id'), c.req.param('sid'))));
app.patch('/api/bids/:id/commitments/:cid', async (c) => {
  const id = c.req.param('id');
  const b = await body<{ status: Commitment['status'] }>(c);
  const list = bids.get<Commitment[]>(id, F.commitments, []);
  if (!list.some((x) => x.id === c.req.param('cid'))) throw new HttpError(404, '약속 항목 없음');
  bids.put(id, F.commitments, list.map((x) => (x.id === c.req.param('cid') ? { ...x, status: b.status } : x)));
  return c.json({ ok: true });
});

/* ───────── 출력 (FE-11, BE-10) ───────── */
app.post('/api/bids/:id/deliverables', async (c) => {
  notRunning(c.req.param('id'));
  return c.json(await runStage7(c.req.param('id')));
});
app.get('/api/bids/:id/files/:name', (c) => {
  const name = path.basename(c.req.param('name'));
  const f = bidPath(c.req.param('id'), '6_out', name);
  if (!fs.existsSync(f)) throw new HttpError(404, '파일 없음');
  return new Response(fs.readFileSync(f), { headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } });
});

/* ───────── 확인 필요 (FE-12) ───────── */
app.patch('/api/bids/:id/checks/:cid', async (c) => {
  const id = c.req.param('id');
  const b = await body<{ status: CheckStatus; value?: string; who: string }>(c);
  if (!['미해결', '값 입력', '확인 완료', '사용 안 함'].includes(b.status)) throw new HttpError(400, '알 수 없는 상태');
  const list = bids.getChecks(id);
  if (!list.some((x) => x.id === c.req.param('cid'))) throw new HttpError(404, '확인 필요 항목 없음');
  const by = b.status === '미해결' ? undefined : who(b.who);
  bids.put(id, F.checks, list.map((x) => (x.id === c.req.param('cid') ? { ...x, status: b.status, value: b.value, resolvedBy: by, resolvedAt: by ? nowIso() : undefined } : x)));
  return c.json({ ok: true });
});

/* ───────── 사업영역 프로필 (FE-14, BE-04) ───────── */
app.get('/api/profile', (c) => c.json(profile.getProfile()));
app.get('/api/profile/cards', (c) => c.json(profile.getCards()));
app.get('/api/profile/areas', (c) => c.json(profile.getAreas()));
app.post('/api/profile/cards', async (c) => {
  const b = await body<profile.NewCard & { by: string }>(c);
  const { by, ...card } = b;
  return c.json(profile.createCard(card, who(by)), 201);
});
app.patch('/api/profile/cards/:cid', async (c) => {
  const b = await body<Record<string, unknown> & { by: string }>(c);
  const { by, ...patch } = b;
  return c.json(profile.updateCard(c.req.param('cid'), patch, who(by)));
});
app.post('/api/profile/cards/:cid/status', async (c) => {
  const b = await body<{ to: CardStatus; by: string; evidence?: { kind: string; location: string }; note?: string }>(c);
  return c.json(profile.changeStatus(c.req.param('cid'), b.to, who(b.by), b.evidence, b.note));
});
/** 문서에서 카드 후보 추출: multipart(file) 또는 JSON {bidId, sourceId, by} */
app.post('/api/profile/extract', async (c) => {
  let ex: Extraction;
  let by: string;
  if ((c.req.header('content-type') ?? '').includes('multipart')) {
    const form = await c.req.parseBody();
    const file = form['file'];
    if (!(file instanceof File)) throw new HttpError(400, 'file이 없습니다');
    by = who(form['by']);
    const tmp = path.join(config.dataDir, 'profile', 'uploads', `${Date.now()}_${path.basename(file.name)}`);
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
    ex = await extractFile(tmp, 'upload', file.name);
  } else {
    const b = await body<{ bidId: string; sourceId: string; by: string }>(c);
    by = who(b.by);
    const e = bids.get<Extraction | null>(b.bidId, F.extract(b.sourceId), null);
    if (!e) throw new HttpError(404, '추출 결과 없음');
    ex = e;
  }
  return c.json(await extractCardCandidates(ex, by));
});
