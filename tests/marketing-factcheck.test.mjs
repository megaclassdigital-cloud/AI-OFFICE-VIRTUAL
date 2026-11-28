import { test, expect } from 'vitest';
import { fabricationIssues, sourceIssues, fieldIssues } from '../scripts/marketing/factcheck.mjs';
import { deriveDescription } from '../scripts/marketing/enrich.mjs';
import { applyPush, decideNext, TASKS, MAX_REWORKS } from '../scripts/marketing/orchestrator-core.mjs';

const fakeFetch = (pages) => async (url) => {
  const p = pages[url];
  if (p === undefined) return { status: 404, ok: false, headers: new Headers() };
  if (p === 403) return { status: 403, ok: false, headers: new Headers() };
  return { status: 200, ok: true, headers: new Headers({ 'content-type': 'text/html' }), text: async () => p };
};
const pages = { 'https://a.test/x': '<p>bounce rate naik <b>32</b>% dan 8,4 persen</p>', 'https://b.test/y': 403 };

test('bukti karangan ditolak; ilustrasi berlabel lolos', () => {
  expect(fabricationIssues('Menurut survei informal, harga naik.')).toHaveLength(1);
  expect(fabricationIssues('Klien UMKM yang pindah melaporkan peningkatan.')).toHaveLength(1);
  expect(fabricationIssues('Contoh nyata: toko online di Bandung.')).toHaveLength(1);
  expect(fabricationIssues('## Intro: masalah\n\nIsi.')).toHaveLength(1);
  expect(fabricationIssues('Ilustrasi (angka andaian): toko online memuat 5 detik.')).toEqual([]);
});

test('angka harus ada di sumbernya dan tautan harus hidup', async () => {
  const check = (content, extra = {}) => sourceIssues({ content, ...extra }, { fetchImpl: fakeFetch(pages) });
  expect(await check('Bounce naik 32% menurut [riset](https://a.test/x), atau 8.4%.\n\nLihat [A](https://a.test/x).')).toEqual([]);
  expect((await check('Bounce naik 90% menurut [riset](https://a.test/x).'))[0]).toContain('90% tidak ada di sumber');
  expect((await check('Rata-rata konversi 45% di Indonesia.'))[0]).toContain('statistik 45%');
  expect((await check('Baca [ini](https://mati.test/z).'))[0]).toContain('tautan mati');
  expect(await check('Menurut [laporan](https://b.test/y) naik 12%.')).toEqual([]); // diblokir bot: tidak bisa dipastikan
  expect(await check('Ilustrasi (angka andaian): konversi 5%, lalu 10%.')).toEqual([]);
  expect(await check('Jika SLA di bawah 99% minta kompensasi. DP 50% di awal.')).toEqual([]);
  expect((await check('Isi tanpa angka.', { title: 'Kehilangan 70% Pengunjung' }))[0]).toContain('judul/meta');
  expect((await check('Isi.', { faq: [{ q: 'Berapa?', a: '53% pengunjung pergi.' }] }))[0]).toContain('53%'); // FAQ ikut diperiksa
  expect(await check('Lihat [artikel](/artikel/terjadwal).')).toHaveLength(1);
  expect(await sourceIssues({ content: 'Lihat [artikel](/artikel/terjadwal).' }, { fetchImpl: fakeFetch(pages), slugs: ['terjadwal'] })).toEqual([]);
});

test('kriteria field minimal', () => {
  const ok = {
    title: 'Judul artikel yang cukup panjang untuk pencarian', excerpt: 'ringkas', category: 'Website', author_name: 'Tim', lang: 'id', focus_keyword: 'judul artikel',
    content: `## A\n\n## B\n\n## C\n\n[a](/x) [b](/y) [c](/z)\n\n${'kata '.repeat(850)}`, sources: [{ url: 'https://a' }, { url: 'https://b' }],
    meta_description: 'm'.repeat(130), faq: [{ q: 'q1', a: 'a' }, { q: 'q2', a: 'a' }],
  };
  expect(fieldIssues(ok)).toEqual({ content: [], meta: [] });
  const bad = fieldIssues({ ...ok, faq: [], meta_description: 'pendek', content: 'sedikit' });
  expect(bad.meta.join()).toMatch(/FAQ.*|meta_description/);
  expect(bad.content.join()).toContain('minimal 800');
});

test('meta description cadangan selalu 110-160 karakter', () => {
  const d = deriveDescription({ content: `## Judul\n\n${'Pemilik usaha sering bingung memilih jasa website yang tepat. '.repeat(5)}` });
  expect(d.length).toBeGreaterThanOrEqual(110);
  expect(d.length).toBeLessThanOrEqual(160);
});

test('penolakan kirim kembali ke agen dengan alasan, bukan dibuang; berhenti setelah batas', () => {
  const ctx = { now: new Date('2026-11-27T03:00:00Z'), freeMemMB: 2000, openIssues: 0, pendingGuidelines: [] };
  let st = { weeklyPlan: '2026-W48', siteAuditWeek: '2026-W48', backlinkWeek: '2026-W48', competitorWeek: '2026-W48', pendingPush: { path: 'a.md', meta: {}, twinOf: 's' } };
  st = applyPush(st, false, { code: 2, reason: 'angka 90% tidak ada' });
  const d = decideNext(st, ctx);
  expect(d).toMatchObject({ task: 'verify-article', path: 'a.md', notes: 'angka 90% tidak ada' });
  expect(TASKS[d.task](d).description).toContain('angka 90% tidak ada');
  expect(st.draft.twinOf).toBe('s'); // tetap kembaran setelah diperbaiki
  for (let i = 1; i < MAX_REWORKS; i++) st = applyPush({ ...st, pendingVerify: null, pendingPush: { path: 'a.md' } }, false, { code: 4 });
  expect(st.pendingMeta).toBe('a.md');
  st = applyPush({ ...st, pendingMeta: null, pendingPush: { path: 'a.md' } }, false, { code: 2 });
  expect(st.pendingVerify ?? null).toBeNull();
  expect(st.pendingPush).toBeNull();
});
