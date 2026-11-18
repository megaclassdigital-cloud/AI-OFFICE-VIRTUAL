import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickEmailCandidates, shouldStart, intake, emailTask } from '../scripts/marketing/email-lane.mjs';

const db = [
  { nama: 'Klinik A', kategori: 'klinik', kota: 'Tangerang', website: 'https://a.id', kontak: { email: ['Info@A.id'] }, diambil: '2026-11-18' },
  { nama: 'Toko B', kategori: 'toko', kota: 'Depok', website: null, kontak: { email: ['b@gmail.com'] }, diambil: '2026-11-17' },
  { nama: 'C', kontak: { email: [] } },
  { nama: 'D', website: 'https://d.id', kontak: { email: ['noreply@d.id'] } },
  { nama: 'E', website: 'https://e.id', kontak: { email: ['logo@2x.png'] } },
];
const body = 'Halo, kami melihat situs klinik Anda belum nyaman dibuka di ponsel sehingga calon pasien mudah pergi. '.repeat(2) + 'Boleh kami kirim saran singkat? Kalau tidak berkenan, balas STOP.';
const draft = (to) => ({ to, subject: 'Situs klinik di ponsel', body, temuan: 'situs tidak mobile friendly di halaman utama', nama: 'Klinik A' });

describe('email-lane', () => {
  it('kandidat: email sah, berwebsite dulu, tanpa noreply/gambar/duplikat/ditolak', () => {
    const c = pickEmailCandidates(db, [], [], 5); expect(c.map((x) => x.email)).toEqual(['info@a.id', 'b@gmail.com']);
    expect(pickEmailCandidates(db, [{ to: 'info@a.id' }], [], 5).map((x) => x.email)).toEqual(['b@gmail.com']);
    expect(pickEmailCandidates(db, [], ['b@gmail.com'], 5).map((x) => x.email)).toEqual(['info@a.id']);
  });
  it('shouldStart: gerbang berurutan', () => {
    const ok = { st: {}, ready: 0, candidates: [{}], freeMemMB: 900, hourWib: 10, runsToday: 0, enabled: true };
    expect(shouldStart(ok).go).toBe(true);
    expect(shouldStart({ ...ok, enabled: false }).go).toBe(false);
    expect(shouldStart({ ...ok, st: { issueId: 'x' } }).go).toBe(false);
    expect(shouldStart({ ...ok, freeMemMB: 300 }).go).toBe(false);
    expect(shouldStart({ ...ok, ready: 6 }).go).toBe(false);
    expect(shouldStart({ ...ok, candidates: [] }).go).toBe(false);
    expect(shouldStart({ ...ok, runsToday: 3 }).go).toBe(false);
  });
  it('emailTask memuat kandidat dan berkas keluaran', () => {
    const t = emailTask({ draftPath: 'X/draft.json', candidates: pickEmailCandidates(db, [], [], 2) });
    expect(t.description).toMatch(/info@a\.id/); expect(t.description).toMatch(/X\/draft\.json/);
  });
  it('intake: hanya kandidat + lolos validasi masuk antrean', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elane-')); const f = path.join(dir, 'd.json');
    fs.writeFileSync(f, JSON.stringify({ drafts: [draft('info@a.id'), draft('lain@x.id'), { ...draft('b@gmail.com'), body: 'pendek' }] }));
    const r = intake({ draftFile: f, emailDir: dir, suppressionFile: path.join(dir, 'none.json'), allowed: ['info@a.id', 'b@gmail.com'] });
    expect(r.accepted.map((x) => x.to)).toEqual(['info@a.id']); expect(r.rejected.map((x) => x.to)).toEqual(['lain@x.id', 'b@gmail.com']);
    expect(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8')).toMatch(/"status":"siap"/);
    const r2 = intake({ draftFile: f, emailDir: dir, suppressionFile: path.join(dir, 'none.json'), allowed: ['info@a.id'] }); expect(r2.accepted).toHaveLength(0); // sudah pernah dihubungi
  });
});
