import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickEmailCandidates, shouldStart, intake, emailTask } from '../scripts/marketing/email-lane.mjs';
import { dueFollowUps } from '../scripts/marketing/email-core.mjs';

const db = [
  { nama: 'Klinik A', kategori: 'klinik', kota: 'Tangerang', website: 'https://a.id', kontak: { email: ['Info@A.id'] }, diambil: '2026-11-18' },
  { nama: 'Toko B', kategori: 'toko', kota: 'Depok', website: null, kontak: { email: ['b@gmail.com'] }, diambil: '2026-11-17' },
  { nama: 'C', kontak: { email: [] } },
  { nama: 'D', website: 'https://d.id', kontak: { email: ['noreply@d.id'] } },
  { nama: 'E', website: 'https://e.id', kontak: { email: ['logo@2x.png'] } },
];
const body = 'Di situs Klinik A, pasien yang mau booking harus chat WhatsApp dulu, tidak ada pilihan tanggal dan jam. Akibatnya yang mencari jadwal malam hari sering berhenti di situ. Saya Farrel dari Mega Class Digital, kami membuat website custom dan sistem booking online untuk klinik dan usaha lokal. Siapa yang sekarang mengurus website Klinik A?';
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
    expect(t.description).toMatch(/Mega Class Digital/); expect(t.description).toMatch(/GAYA TULIS/); expect(t.description).not.toMatch(/WAJIB mengandung kata "STOP"/);
  });
  it('follow up: jatuh tempo hanya bila terbukti terkirim, kotak surat dicek sesudahnya, belum balas/WhatsApp', () => {
    const t0 = Date.parse('2026-11-18T08:00:00Z'); const D = 86400000;
    const q = [{ to: 'a@x.id', status: 'terkirim', sentAt: new Date(t0).toISOString(), verifiedAt: 'v', subject: 'S' }, { to: 'b@x.id', status: 'terkirim', sentAt: new Date(t0).toISOString(), subject: 'S' }, { to: 'c@x.id', status: 'terkirim', sentAt: new Date(t0).toISOString(), verifiedAt: 'v', replied: true, subject: 'S' }, { to: 'd@x.id', status: 'terkirim', sentAt: new Date(t0).toISOString(), verifiedAt: 'v', subject: 'S' }];
    const base = { nowMs: t0 + 4 * D, mailboxCheckedAtMs: t0 + 3.5 * D, contacts: { 'd@x.id': { whatsapp: true } } };
    expect(dueFollowUps(q, base).map((x) => x.to)).toEqual(['a@x.id']); // b belum terbukti, c membalas, d WhatsApp
    expect(dueFollowUps(q, { ...base, nowMs: t0 + 2 * D }).length).toBe(0); // belum jatuh tempo
    expect(dueFollowUps(q, { ...base, mailboxCheckedAtMs: t0 + 1 * D }).length).toBe(0); // kotak surat belum dicek sesudah jatuh tempo
    expect(dueFollowUps([...q, { to: 'a@x.id', tahap: 2, status: 'siap' }], base).length).toBe(0); // sudah ada tahap 2
  });
  it('intake tahap 2: alamat yang sudah dihubungi boleh, subjek wajib beda, tanpa temuan', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elane2-')); const f = path.join(dir, 'd.json');
    fs.writeFileSync(path.join(dir, 'queue.jsonl'), JSON.stringify({ to: 'info@a.id', subject: 'Situs klinik di ponsel', body, temuan: 'situs tidak mobile friendly', nama: 'Klinik A', status: 'terkirim', sentAt: 'x', verifiedAt: 'v' }) + '\n');
    const fu = 'Satu hal lagi di situs Klinik A: halaman layanannya tidak menampilkan harga, jadi calon pasien harus bertanya dulu. Kami di Mega Class Digital biasa membuat halaman layanan dan booking custom yang langsung menampilkan harga dan jadwal. Apakah pemilik klinik yang memegang keputusan soal website?';
    fs.writeFileSync(f, JSON.stringify({ drafts: [{ to: 'info@a.id', subject: 'Situs klinik di ponsel', body: fu }] }));
    const same = intake({ draftFile: f, emailDir: dir, suppressionFile: path.join(dir, 'none.json'), allowed: ['info@a.id'], tahap: 2 }); expect(same.rejected[0].alasan).toMatch(/beda/);
    fs.writeFileSync(f, JSON.stringify({ drafts: [{ to: 'info@a.id', subject: 'Menyambung soal situs klinik', body: fu }] }));
    const ok = intake({ draftFile: f, emailDir: dir, suppressionFile: path.join(dir, 'none.json'), allowed: ['info@a.id'], tahap: 2 }); expect(ok.accepted).toHaveLength(1); expect(ok.accepted[0]).toMatchObject({ tahap: 2, temuan: 'situs tidak mobile friendly', nama: 'Klinik A' });
    expect(intake({ draftFile: f, emailDir: dir, suppressionFile: path.join(dir, 'none.json'), allowed: ['info@a.id'], tahap: 2 }).accepted).toHaveLength(0); // tahap 2 tidak ganda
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
