import crypto from 'node:crypto';

export const nowIso = () => new Date().toISOString();
export const sha256 = (buf: Buffer | string) => crypto.createHash('sha256').update(buf).digest('hex');
export const shortId = () => crypto.randomBytes(3).toString('hex');

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

/** 공백·기호 차이를 무시한 비교용 정규화 */
export const norm = (s: string) => s.replace(/[\s ·•ㆍᆞ‧∼~'"“”‘’]/g, '').toLowerCase();

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** 동시 실행 제한 map */
export async function pMap<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export const uniq = <T>(a: T[]) => [...new Set(a)];
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
