import { describe, it, expect } from 'vitest';
import { periodOf, dayIdx, advance, freshState, raiseTarget, snapshot, valueFor, KPIS, extractRefs } from '../scripts/marketing/kpi.mjs';

const DAYMS = 86400000;
// Senin 2026-11-16 00:00 WIB = 2026-11-15T17:00Z
const MON = Date.parse('2026-11-15T17:00:00Z');
const at = (dayOffset, hour = 5) => new Date(MON + dayOffset * DAYMS + hour * 3600e3).toISOString();
const leadsKpi = KPIS.find((k) => k.id === 'leads');

describe('periode', () => {
  it('minggu mulai Senin WIB dan blok 3 hari berurutan', () => {
    const w = periodOf('w7', MON + 2 * DAYMS); expect(w.endDay - w.startDay).toBe(6); expect(dayIdx(MON)).toBe(w.startDay);
    const a = periodOf('p3', MON), b = periodOf('p3', MON + 3 * DAYMS); expect(b.startDay).toBe(a.endDay + 1);
  });
  it('batas tengah malam WIB: 23.59 WIB dan 00.01 WIB beda hari', () => {
    expect(dayIdx(MON + DAYMS - 60000)).toBe(dayIdx(MON)); expect(dayIdx(MON + DAYMS + 60000)).toBe(dayIdx(MON) + 1);
  });
});

describe('target naik otomatis', () => {
  const evAt = (days) => days.map((d) => ({ at: at(d), source: 'situs-wa' }));
  const p1 = periodOf('p3', MON); // blok pertama
  const start = p1.startDay * DAYMS - 7 * 3600e3 + 3600e3; // 01.00 WIB hari pertama blok
  it('naik setelah 2 periode berturut-turut tercapai, x1,5 minimal +1', () => {
    expect(raiseTarget(3)).toBe(5); expect(raiseTarget(1)).toBe(2); expect(raiseTarget(10)).toBe(15);
    const s0 = freshState(start);
    const first = (p1.startDay - dayIdx(MON)); // offset hari relatif MON
    const ev = []; for (let b = 0; b < 2; b++) for (let i = 0; i < 3; i++) ev.push({ at: at(first + b * 3, 5 + i), source: 'situs-wa' });
    const now = start + 7 * DAYMS; // jauh setelah dua blok pertama tertutup
    const s1 = advance(s0, { events: ev, gsc: [] }, now);
    expect(s1.raises.filter((r) => r.kpi === 'leads')).toHaveLength(1);
    expect(s1.targets.leads.target).toBe(5); expect(s1.targets.leads.level).toBe(2); expect(s1.targets.leads.streak).toBe(0);
  });
  it('periode gagal mereset hitungan; target tidak pernah turun', () => {
    const s0 = freshState(start); const first = p1.startDay - dayIdx(MON);
    const ev = []; for (let i = 0; i < 3; i++) ev.push({ at: at(first, 5 + i), source: 'situs-wa' }); // blok 1 tercapai, blok 2 kosong
    const s = advance(s0, { events: ev, gsc: [] }, start + 7 * DAYMS);
    expect(s.targets.leads.target).toBe(3); expect(s.raises.filter((r) => r.kpi === 'leads')).toHaveLength(0); expect(s.targets.leads.streak).toBe(0);
  });
  it('periode berjalan belum dinilai; memproses ulang tidak menggandakan kenaikan', () => {
    const s0 = freshState(start); const first = p1.startDay - dayIdx(MON);
    const ev = []; for (let b = 0; b < 2; b++) for (let i = 0; i < 3; i++) ev.push({ at: at(first + b * 3, 5 + i), source: 'situs-wa' });
    const now = start + 7 * DAYMS; const a = advance(s0, { events: ev, gsc: [] }, now); const b = advance(a, { events: ev, gsc: [] }, now);
    expect(b.raises).toEqual(a.raises); expect(b.targets.leads.target).toBe(a.targets.leads.target);
    expect(advance(s0, { events: ev, gsc: [] }, start + 1000).raises).toHaveLength(0);
  });
  it('data Google tak terbaca tidak menaikkan dan tidak mereset', () => {
    const s0 = freshState(start); const s = advance(s0, { events: [], gsc: [] }, start + 21 * DAYMS);
    expect(s.targets.organic_clicks.target).toBe(5); expect(Object.values(s.closed.organic_clicks).every((c) => c.hit === null)).toBe(true);
  });
  it('klik Google minggu tertutup memakai snapshot terakhir minggu itu', () => {
    const w = periodOf('w7', MON); const k = KPIS.find((x) => x.id === 'organic_clicks');
    const gsc = [{ at: at(1), clicks7: 2 }, { at: at(5), clicks7: 9 }];
    expect(valueFor(k, w, { gsc }).value).toBe(9);
  });
});

describe('lead aktual', () => {
  it('kode ref dibaca dari pesan WhatsApp masuk; klik tanpa pesan tidak dihitung', () => {
    expect(extractRefs('Halo, saya ingin konsultasi\n\n(Ref: k7f3a)')).toEqual(['K7F3A']);
    expect(extractRefs('Ref K7F3A dan Ref: 9HJKM')).toEqual(['K7F3A', '9HJKM']);
    expect(extractRefs('tanpa kode, angka 12345')).toEqual([]);
  });
});

describe('snapshot', () => {
  it('status tercapai saat nilai >= target dan menyertakan target berikutnya', () => {
    const now = MON + 1 * DAYMS; const state = freshState(MON);
    const ev = [0, 1, 2].map((i) => ({ at: at(0, 5 + i), source: 'situs-wa' }));
    const snap = snapshot(state, { events: ev, gsc: [] }, now).find((x) => x.id === 'leads');
    expect(snap.value).toBe(3); expect(snap.status).toBe('tercapai'); expect(snap.nextTarget).toBe(5); expect(snap.bySource['situs-wa']).toBe(3);
  });
});
