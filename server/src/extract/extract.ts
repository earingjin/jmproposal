/**
 * 문서 추출 (BE-02) — py/extract.py(pdfplumber·python-pptx·python-docx)를 부른다.
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { config, SERVER_ROOT } from '../config';
import { shortId } from '../util';

export interface ExtractedPage {
  page: number;
  status: 'ok' | '미추출';
  reason: string | null;
  text: string;
  tables: (string | null)[][][];
}
export interface Extraction {
  sourceId: string;
  fileName: string;
  totalPages: number;
  extractedPages: number;
  pages: ExtractedPage[];
  chunks: { id: string; page: number; kind: 'text' | 'table'; text: string }[];
  failed: { page: number | null; reason: string }[];
}

export function extractFile(file: string, sourceId: string, fileName: string): Promise<Extraction> {
  const out = path.join(os.tmpdir(), `jm-extract-${shortId()}.json`);
  return new Promise((resolve, reject) => {
    execFile(
      config.python,
      ['-I', path.join(SERVER_ROOT, 'py', 'extract.py'), file, out],
      { env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 5 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        if (err) {
          const e = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null };
          const why = e.killed ? `시간 초과 또는 중단(${e.signal ?? '신호 없음'})` : `종료 코드 ${String(e.code ?? '?')}`;
          return reject(new Error(`문서 추출 실패 (${why}): ${stderr.trim() || err.message}`));
        }
        try {
          const r = JSON.parse(fs.readFileSync(out, 'utf8'));
          fs.rmSync(out, { force: true });
          resolve({ sourceId, fileName, ...r });
        } catch (e) {
          reject(e as Error);
        }
      },
    );
  });
}

/** AI에 넣을 형태: 쪽 번호를 붙인 본문. 표는 셀을 | 로 구분한다 */
export function pagesAsText(ex: Extraction, opts: { maxChars?: number } = {}): string {
  const parts: string[] = [];
  let used = 0;
  for (const p of ex.pages) {
    if (p.status !== 'ok') {
      parts.push(`<page n="${p.page}" status="미추출">${p.reason}</page>`);
      continue;
    }
    const tables = p.tables.map((t, i) => `[표 ${i + 1}]\n` + t.map((r) => r.map((c) => (c ?? '').replace(/\n/g, ' ')).join(' | ')).join('\n')).join('\n');
    const block = `<page n="${p.page}">\n${p.text}${tables ? `\n${tables}` : ''}\n</page>`;
    if (opts.maxChars && used + block.length > opts.maxChars) {
      parts.push(`<page n="${p.page}" status="생략">길이 제한으로 생략</page>`);
      continue;
    }
    used += block.length;
    parts.push(block);
  }
  return parts.join('\n');
}
