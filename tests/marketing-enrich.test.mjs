import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMeta, sanitizeMeta, extractSources, ensureInternalLinks, countInternal, enrichPayload, deriveFallbacks } from '../scripts/marketing/enrich.mjs';

const title = 'Panduan Lengkap Harga Pembuatan Website Profesional di Indonesia 2026';

test('META dibaca dari komentar bertata markdown dan pagar kode', () => {
  const m = parseMeta('Selesai.\n**META:** ```json\n{"focus_keyword":"harga pembuatan website","faq":[]}\n```');
  assert.equal(m.focus_keyword, 'harga pembuatan website');
  assert.equal(parseMeta('tidak ada penanda'), null);
  assert.equal(parseMeta('META: {rusak'), null);
});

test('sanitizeMeta: kata kunci harus ada di judul, enum valid, FAQ dibatasi', () => {
  const m = sanitizeMeta({ focus_keyword: 'harga pembuatan website', search_intent: 'ngawur', funnel_stage: 'decision', faq: [{ q: 'Berapa harga website UMKM?', a: 'Kisarannya bergantung pada kebutuhan dan fitur yang dipilih bisnis Anda.' }, { q: 'x', a: 'y' }], cluster: 'Harga Website!' }, { title });
  assert.equal(m.focus_keyword, 'harga pembuatan website');
  assert.equal(m.search_intent, undefined);
  assert.equal(m.funnel_stage, 'decision');
  assert.equal(m.faq.length, 1);
  assert.equal(m.cluster, 'harga-website');
  assert.equal(sanitizeMeta({ focus_keyword: 'bukan di judul' }, { title }).focus_keyword, undefined);
});

test('meta_title/description AI dibuang bila tak memuat kata kunci atau di luar panjang', () => {
  const ok = 'Harga Pembuatan Website Profesional 2026, Cek Kisarannya';
  const m = sanitizeMeta({ focus_keyword: 'harga pembuatan website', meta_title: ok, meta_description: 'terlalu pendek' }, { title });
  assert.equal(m.meta_title, ok);
  assert.equal(m.meta_description, undefined);
  assert.equal(sanitizeMeta({ focus_keyword: 'harga pembuatan website', meta_title: 'Judul Lain Sama Sekali Tanpa Kata Itu Ya Benar' }, { title }).meta_title, undefined);
});

test('sumber diambil dari tautan luar, tanpa situs sendiri dan duplikat', () => {
  const s = extractSources('Lihat [Midtrans](https://midtrans.com/id) dan https://www.example.org/data. Juga [kami](https://megaclassdigital.com/kontak) [lagi](https://midtrans.com/id)');
  assert.deepEqual(s.map((x) => x.url), ['https://midtrans.com/id', 'https://www.example.org/data']);
  assert.equal(s[0].title, 'Midtrans');
});

test('tautan internal ditambah hanya bila kurang dari 3, tanpa mengubah isi lama', () => {
  const a = '## A\nTeks.';
  const b = ensureInternalLinks(a, { related: [{ slug: 'x', title: 'Artikel X' }] });
  assert.ok(b.startsWith(a));
  assert.ok(countInternal(b) >= 3);
  assert.match(b, /\(\/artikel\/x\)/);
  const full = '[a](/jasa-website) [b](/portfolio) [c](/kontak)';
  assert.equal(ensureInternalLinks(full), full);
});

test('fallback: kata kunci selalu bagian dari judul, kategori dari aturan', () => {
  const f = deriveFallbacks({ title, content: 'x' });
  assert.ok(title.toLowerCase().includes(f.focus_keyword));
  assert.equal(f.category, 'Website');
  assert.equal(f.search_intent, 'commercial');
});

test('enrichPayload tanpa meta AI tetap menghasilkan field SEO terisi dan tidak memutasi input', () => {
  const payload = { title, slug: 's', content: '## Pengantar\nHarga pembuatan website itu bervariasi. [Sumber](https://midtrans.com)', meta_title: title.slice(0, 60), meta_description: 'x'.repeat(120), status: 'review' };
  const copy = JSON.stringify(payload);
  const e = enrichPayload(payload, {});
  assert.equal(JSON.stringify(payload), copy);
  assert.ok(e.focus_keyword && e.cluster && e.target_audience && e.category && e.author_name && e.author_role);
  assert.ok(countInternal(e.content) >= 3);
  assert.equal(e.sources[0].url, 'https://midtrans.com');
});

test('enrichPayload memakai meta AI yang valid', () => {
  const e = enrichPayload({ title, slug: 's', content: 'x [a](/jasa-website) [b](/portfolio) [c](/kontak)' }, { meta: { focus_keyword: 'harga pembuatan website', search_intent: 'commercial', brief: 0, faq: [{ q: 'Berapa harga website UMKM?', a: 'Kisarannya bergantung pada kebutuhan dan fitur yang dipilih bisnis Anda.' }], image_alt_text: 'Ilustrasi perbandingan harga website' } });
  assert.equal(e.focus_keyword, 'harga pembuatan website');
  assert.equal(e.faq.length, 1);
  assert.match(e.image_alt_text, /Ilustrasi/);
});
