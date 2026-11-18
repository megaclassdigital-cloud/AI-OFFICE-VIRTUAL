import { describe, it, expect } from 'vitest';
import { pickCandidates } from '../scripts/marketing/db-feed.mjs';
import { researchTask } from '../scripts/marketing/prospects-core.mjs';

const c = (nama, wa, extra = {}) => ({ nama, kategori: 'klinik', kota: 'Tangerang', website: 'https://x.id', diambil: '2026-11-18T01:00:00Z', kontak: { whatsapp: wa ? [wa] : [], telepon: [] }, personil: [], ...extra });

describe('db-feed', () => {
  it('memilih yang punya WhatsApp valid, bukan duplikat prospek/daftar tolak, dan tanpa nomor ganda', () => {
    const db = [c('A', '6281200000001'), c('B', '6281200000002'), c('C', '6281200000003'), c('D', null), c('E', '6281200000001')];
    const r = pickCandidates(db, [{ wa: '6281200000002' }], ['6281200000003'], 5);
    expect(r.map((x) => x.nama)).toEqual(['A']);
  });
  it('mendahulukan yang punya website dan membatasi jumlah', () => {
    const db = [c('NoWeb', '6281200000010', { website: null }), c('Web1', '6281200000011'), c('Web2', '6281200000012')];
    expect(pickCandidates(db, [], [], 2).map((x) => x.nama)).toEqual(['Web1', 'Web2']);
  });
  it('researchTask menyertakan kandidat bila ada, dan tidak bila kosong', () => {
    const cand = pickCandidates([c('A', '6281200000001')], [], [], 1);
    expect(researchTask({ draftPath: 'd.json', kota: 'K', kategori: 'k', candidates: cand }).description).toMatch(/KANDIDAT DARI DATABASE[\s\S]*A \| klinik/);
    expect(researchTask({ draftPath: 'd.json', kota: 'K', kategori: 'k' }).description).not.toMatch(/KANDIDAT DARI DATABASE/);
  });
});
