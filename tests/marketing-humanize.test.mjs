import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixPunctuation, trimBold, lintSlop, humanize } from '../scripts/marketing/humanize.mjs';

test('em dash jadi koma, rentang angka dan harga dibetulkan', () => {
  const r = fixPunctuation('Website bukan lagi kemewahan—sekarang kebutuhan. Harga Rp 1 juta – Rp 5 juta, timeline 1–2 minggu — cepat.');
  assert.ok(!/[—–]/.test(r));
  assert.match(r, /kemewahan, sekarang/);
  assert.match(r, /Rp 1 juta sampai Rp 5 juta/);
  assert.match(r, /1-2 minggu, cepat/);
});

test('emoji dan nomor subjudul dibuang; nomor di daftar berurutan tetap', () => {
  const r = fixPunctuation('### 1. Website Statis\n🚩 **Waspada** harga murah\n1. langkah satu');
  assert.match(r, /^### Website Statis/m);
  assert.ok(!/🚩/u.test(r));
  assert.match(r, /^1\. langkah satu/m);
});

test('blok kode tidak disentuh', () => {
  const src = '```js\nconst a = 1 — 2;\n```\nteks — biasa';
  const r = fixPunctuation(src);
  assert.match(r, /const a = 1 — 2;/);
  assert.match(r, /teks, biasa/);
});

test('trimBold mempertahankan label awal butir, membuang tebal di tengah kalimat', () => {
  const r = trimBold('- **Harga:** mulai **Rp 1 juta** untuk statis\n- **kata** biasa\nParagraf **tetap tebal**.');
  assert.match(r, /^- \*\*Harga:\*\* mulai Rp 1 juta untuk statis/m);
  assert.match(r, /^- kata biasa/m);
  assert.match(r, /Paragraf \*\*tetap tebal\*\*/);
});

test('lintSlop mendeteksi pengisi dan skor naik setelah humanize', () => {
  const slop = 'Di era digital ini, website sangat krusial—tidak dapat dipungkiri. 🚩 **A** **B** **C** **D**\n### 1. Judul\nPada dasarnya ini solusi terbaik yang komprehensif.';
  const a = lintSlop(slop);
  assert.ok(a.fillerHits >= 5);
  assert.equal(a.emDash, 1);
  assert.equal(a.emoji, 1);
  const h = humanize(slop);
  assert.ok(h.after.score >= h.before.score);
  assert.equal(h.after.emDash, 0);
  assert.equal(h.after.emoji, 0);
  assert.equal(h.after.numberedHeadings, 0);
});

test('teks bersih mendapat skor tinggi', () => {
  const clean = 'Website toko online biasanya Rp 5 juta sampai Rp 25 juta. Angka itu bergantung pada jumlah produk.\n\nSatu hal yang sering terlewat: biaya perpanjangan domain tiap tahun.';
  assert.ok(lintSlop(clean).score >= 90);
});
