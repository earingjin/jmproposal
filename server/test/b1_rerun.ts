/**
 * B-1 보완 시험: BE-03.6 (문서 간 수치 쌍 단계 추가 후), BE-04.3 (관계사 문장이 든 시험 문서)
 * b1_analysis.ts를 먼저 돌린 데이터 폴더를 이어 쓴다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, GET, POST, saveResults, startServer, TMP, waitRun } from './lib';

const srv = await startServer('b1_analysis', 18802);
const bids = (await GET(srv, '/api/bids')).data;
const main = bids.find((b: any) => b.name.includes('분석 시험')).id;
await POST(srv, `/api/bids/${main}/run`, { fromStage: 1, only: true });
await waitRun(srv, main, 40 * 60 * 1000);
const rfp = (await GET(srv, `/api/bids/${main}`)).data.data.rfp;
fs.writeFileSync(path.join(TMP, 'b1_rfp_analysis_3.json'), JSON.stringify(rfp, null, 2));
const mm = rfp.mismatches.find((m: any) => m.values.some((v: any) => v.value.includes('258')) && m.values.some((v: any) => v.value.includes('260')));
check('BE-03.6 258명 vs 260명', !!mm, mm ? `${mm.id} ${mm.item}: ${mm.values.map((v: any) => `${v.value}(${v.source.slice(0, 14)}… p.${v.page})`).join(' vs ')} / 본문 검사 규칙 ${mm.pattern}` : JSON.stringify(rfp.mismatches).slice(0, 600));
console.log(`  ℹ 불일치 ${rfp.mismatches.length}건: ${rfp.mismatches.map((m: any) => m.item).join(', ')}`);
await srv.stop();

const ps = await startServer('b1_profile', 18803, { JM_SEED_PROFILE: '0' });
const doc = path.join(TMP, 'company_intro_test.txt');
fs.writeFileSync(
  doc,
  `회사 소개 (시험 문서)
㈜제이엠커리어는 2005년 설립된 고용서비스 전문기업으로 국민취업지원제도를 위탁 운영하고 있다.
관계사 위너스제이엠은 재직자 EAP 심리안정 프로그램을 연 30개 기업에 제공하였다.
관계사 제이엠코아는 서치펌으로 경력직 채용 수요를 공유한다.
관계사 미래솔은 온라인 교육 플랫폼을 운영한다.
`,
);
const fd = new FormData();
fd.append('file', new Blob([fs.readFileSync(doc)]), '회사소개_시험.txt');
fd.append('by', '프로필 담당자');
const rep: any = await (await fetch(`${ps.base}/api/profile/extract`, { method: 'POST', body: fd })).json();
const all: any[] = ((await (await fetch(`${ps.base}/api/profile/cards`)).json()) as any[]).filter((c: any) => (c.source ?? '').includes('회사소개_시험'));
void rep;
const affs = all.filter((c: any) => /위너스제이엠|제이엠코아|미래솔/.test(`${c.entity} ${c.title} ${Object.values(c.fields).join(' ')}`));
check('BE-04.3 관계사 카드 (시험 문서)', affs.length >= 3 && affs.every((c: any) => c.entity !== '제이엠커리어' && c.usage === '참고' && c.status === '미확인'), affs.map((c: any) => `${c.id} ${c.title} → 법인 ${c.entity}, 용도 ${c.usage}`).join(' / '));
await ps.stop();
saveResults('b1_rerun');
