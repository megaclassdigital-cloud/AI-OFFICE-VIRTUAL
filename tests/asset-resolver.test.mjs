import { describe, it, expect } from 'vitest';
import { enrichWorldScene, detectConcepts, KINDS } from '../scripts/megaclass/asset-resolver.mjs';

describe('asset-resolver (pencerna konteks naskah)', () => {
  it('kekacauan dokumen manual -> tumpukan, kotak, kopi + efek kacau', () => {
    const d = enrichWorldScene({ caption: 'Dokumen berantakan dan follow-up sering telat karena serba manual', data: {} });
    const kinds = d.benda.map((b) => b.jenis);
    expect(kinds).toEqual(expect.arrayContaining(['tumpukan', 'kopi']));
    expect(d.efek.some((e) => e.jenis === 'kacau')).toBe(true);
    expect(d.set).toBe('kantor');
  });
  it('otomasi sistem -> server + rak + efek nyala; aset Video Editor tidak ditimpa dan tidak digandakan', () => {
    const own = { id: 'mine', jenis: 'server', di: [0, -3] };
    const d = enrichWorldScene({ caption: 'Sistem otomatis membalas pelanggan', data: { benda: [own] } });
    expect(d.benda[0]).toEqual(own);
    expect(d.benda.filter((b) => b.jenis === 'server')).toHaveLength(1);
    expect(d.efek.some((e) => e.jenis === 'nyala')).toBe(true);
  });
  it('selalu dalam kosakata skema, id unik, posisi dalam batas, maks 12', () => {
    const d = enrichWorldScene({ caption: 'Website, data penjualan, dokumen, tim, kirim paket, sistem otomatis', data: {} }, { target: 20 });
    expect(d.benda.length).toBeLessThanOrEqual(12);
    expect(new Set(d.benda.map((b) => b.id)).size).toBe(d.benda.length);
    for (const b of d.benda) { expect(KINDS).toContain(b.jenis); expect(Math.abs(b.di[0])).toBeLessThanOrEqual(2.6); expect(b.di[1]).toBeGreaterThanOrEqual(-4.5); expect(b.di[1]).toBeLessThanOrEqual(2); }
  });
  it('deterministik dan memilih set menurut konteks', () => {
    const s = { caption: 'Konten video studio kreatif', data: {} };
    expect(enrichWorldScene(s)).toEqual(enrichWorldScene(s));
    expect(enrichWorldScene(s).set).toBe('studio');
    expect(detectConcepts('tidak ada kata kunci apa pun')).toEqual([]);
  });
});

import { enrichStoryboard } from '../scripts/megaclass/asset-resolver.mjs';
describe('enrichStoryboard', () => {
  const dunia = (caption, benda = []) => ({ type: 'dunia', seconds: 4, label: 'x', caption, data: { set: 'kantor', cam: { mode: 'orbit' }, benda } });
  it('hanya menyentuh adegan dunia, tanpa menumpuk benda, hasil lolos checkDunia', () => {
    const sb = { id: 'MC-X', scenes: [{ type: 'hook', seconds: 3, caption: 'dokumen berantakan', data: {} }, dunia('Dokumen berantakan dan serba manual', [{ id: 'm', jenis: 'meja', di: [-1.6, -2.4] }])] };
    const { storyboard, notes } = enrichStoryboard(sb);
    expect(storyboard.scenes[0]).toBe(sb.scenes[0]);
    const b = storyboard.scenes[1].data.benda;
    expect(b.length).toBeGreaterThan(1);
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (b[i].di && b[j].di) expect(Math.hypot(b[i].di[0] - b[j].di[0], b[i].di[1] - b[j].di[1])).toBeGreaterThanOrEqual(1.0);
    expect(notes.length).toBe(1);
  });
});
