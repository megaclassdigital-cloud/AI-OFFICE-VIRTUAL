import { test, expect } from 'vitest';
import { parseDraft, stripDraftMeta } from '../scripts/marketing/push-draft.mjs';

const BODY = 'Pemilik UMKM sering bingung memilih penyedia jasa website yang tepat untuk usahanya.\n\n## Pembuka\n\nStatus: paragraf biasa di tengah tetap utuh.';

test('front matter di awal isi dibuang, juga bila tanpa pagar ---', () => {
  const d = parseDraft(`# Judul\n\ntitle: "Judul"\nslug: judul\nmeta_description: "ringkas"\npublished_date: null\nstatus: draft\nai_generated: true\n\n${BODY}`);
  expect(d.content).toBe(BODY);
  expect(d.excerpt.startsWith('Pemilik UMKM')).toBe(true);
});

test('baris Meta Description dibuang, satu baris maupun label lalu teks', () => {
  expect(stripDraftMeta(`**Meta description:** Ringkasan SEO.\n\n${BODY}`)).toBe(BODY);
  expect(stripDraftMeta(`**Meta Description:**\r\nRingkasan SEO.\r\n\r\n${BODY}`)).toBe(BODY);
  expect(stripDraftMeta(`Subjudul pembuka.\n\n**Meta Description:** Ringkasan.\n\n${BODY}`)).toBe(`Subjudul pembuka.\n\n${BODY}`);
});

test('label sendirian tidak ikut menghapus subjudul', () => {
  expect(stripDraftMeta(`**Meta Description:**\n## Pembuka\n\nIsi.`)).toBe('## Pembuka\n\nIsi.');
});

test('draf tanpa H1: judul diambil dari front matter, bloknya tidak ikut ke isi', () => {
  const d = parseDraft(`---\ntitle: "Judul dari front matter"\nslug: judul\ntags: [a, b]\n---\n\n${BODY}`);
  expect(d.title).toBe('Judul dari front matter');
  expect(d.content).toBe(BODY);
  expect(() => parseDraft(BODY)).toThrow('judul');
});
