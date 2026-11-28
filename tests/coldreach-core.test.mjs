import { describe, it, expect } from 'vitest';
import { canSendNow, dailyCap, isOptOut, renderNightlyReport, summarize } from '../scripts/marketing/coldreach-core.mjs';

const cfg = { timezoneOffsetMinutes: 420, startDate: '2026-11-20', sendWindow: { start: '09:00', end: '17:00' }, intervalMinutes: 45, jitterMinutes: 10,
  ramp: [{ fromDay: 0, maxPerDay: 5 }, { fromDay: 3, maxPerDay: 10 }, { fromDay: 7, maxPerDay: 15 }, { fromDay: 14, maxPerDay: 20 }], optOutWords: ['stop', 'berhenti'] };
const wib = (iso) => Date.parse(iso + '+07:00');

describe('cold reach: pagar kirim', () => {
  it('menolak bila WhatsApp belum login (startDate kosong)', () => {
    expect(canSendNow({ now: wib('2026-11-20T10:00:00'), cfg: { ...cfg, startDate: null }, sentToday: 0 }).code).toBe('belum-login');
  });
  it('batas harian naik bertahap menurut umur kampanye', () => {
    expect(dailyCap(cfg, wib('2026-11-20T10:00:00'))).toBe(5);
    expect(dailyCap(cfg, wib('2026-11-23T10:00:00'))).toBe(10);
    expect(dailyCap(cfg, wib('2026-11-27T10:00:00'))).toBe(15);
    expect(dailyCap(cfg, wib('2026-12-04T10:00:00'))).toBe(20);
    expect(dailyCap(cfg, wib('2026-11-19T10:00:00'))).toBe(0);
  });
  it('menolak di luar jendela waktu, saat batas tercapai, dan sebelum jeda lewat', () => {
    expect(canSendNow({ now: wib('2026-11-20T08:30:00'), cfg, sentToday: 0, jitterMin: 0 }).code).toBe('luar-jam');
    expect(canSendNow({ now: wib('2026-11-20T17:00:00'), cfg, sentToday: 0, jitterMin: 0 }).code).toBe('luar-jam');
    expect(canSendNow({ now: wib('2026-11-20T10:00:00'), cfg, sentToday: 5, jitterMin: 0 }).code).toBe('batas-harian');
    expect(canSendNow({ now: wib('2026-11-20T10:00:00'), cfg, sentToday: 1, lastSentAtMs: wib('2026-11-20T09:30:00'), jitterMin: 0 }).code).toBe('jeda');
  });
  it('mengizinkan bila semua syarat terpenuhi', () => {
    expect(canSendNow({ now: wib('2026-11-20T10:30:00'), cfg, sentToday: 1, lastSentAtMs: wib('2026-11-20T09:30:00'), jitterMin: 5 }).allow).toBe(true);
  });
  it('mengenali permintaan berhenti', () => {
    expect(isOptOut('tolong STOP ya', cfg)).toBe(true);
    expect(isOptOut('boleh lanjut', cfg)).toBe(false);
  });
});

describe('cold reach: laporan malam', () => {
  const mk = (type, iso, extra = {}) => ({ type, at: new Date(wib(iso)).toISOString(), ...extra });
  const entries = [mk('research', '2026-11-20T10:00:00', { source: 'maps' }), mk('research', '2026-11-20T11:00:00', { source: 'maps' }),
    mk('sent', '2026-11-20T12:00:00'), mk('sent', '2026-11-20T13:00:00'), mk('reply', '2026-11-20T14:00:00'), mk('hot', '2026-11-20T14:01:00'), mk('sent', '2026-11-19T12:00:00')];
  it('menghitung persen dari ledger, bukan perkiraan', () => {
    const s = summarize(entries, '2026-11-20');
    expect(s.today).toMatchObject({ research: 2, sent: 2, reply: 1, hot: 1 });
    expect(s.all.sent).toBe(3); expect(s.hotOfSent).toBe(33); expect(s.hotOfReplies).toBe(100); expect(s.sources).toEqual({ maps: 2 });
  });
  it('laporan jujur saat belum ada pesan terkirim', () => {
    expect(renderNightlyReport(summarize([], '2026-11-20'))).toMatch(/Belum ada pesan terkirim/);
  });
});

describe('ledger fail dan hari libur', () => {
  it('tipe fail dikenal, dihitung di ringkasan, dan skipDays menahan pengiriman', async () => {
    const m = await import('../scripts/marketing/coldreach-core.mjs');
    expect(m.TYPES).toContain('fail');
    const s = m.summarize([{ at: '2026-11-21T03:00:00.000Z', type: 'fail' }, { at: '2026-11-21T03:10:00.000Z', type: 'sent' }], '2026-11-21');
    expect(s.today.fail).toBe(1); expect(s.today.sent).toBe(1);
    const cfg = { startDate: '2026-11-20', timezoneOffsetMinutes: 420, sendWindow: { start: '09:00', end: '17:00' }, intervalMinutes: 45, jitterMinutes: 0, skipDays: [0], ramp: [{ fromDay: 0, maxPerDay: 5 }] };
    const sunday = Date.parse('2026-11-22T03:00:00Z'); // Minggu 10:00 WIB
    expect(m.canSendNow({ now: sunday, cfg, sentToday: 0, jitterMin: 0 }).code).toBe('hari-libur');
    expect(m.canSendNow({ now: Date.parse('2026-11-21T03:00:00Z'), cfg, sentToday: 0, jitterMin: 0 }).allow).toBe(true);
  });
});
