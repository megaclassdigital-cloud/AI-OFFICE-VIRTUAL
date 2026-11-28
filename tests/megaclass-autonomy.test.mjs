import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideStart, breakerShouldTrip, inQuietHours, mergeSettings } from '../scripts/megaclass/autonomy-core.mjs';

const base = { settings: {}, nowMs: 10 * 3_600_000, bootMs: 0, freeMemMB: 4000, awaitingOwner: 0, startedToday: 0, outcomes: [] };

describe('autonomy-core Mega Class (meniru EdukasiAI)', () => {
  it('boleh memulai bila semua aman', () => { const d = decideStart(base); expect(d.allow).toBe(true); expect(d.limit).toBeGreaterThan(0); });
  it('menahan saat pemanasan setelah boot', () => { expect(decideStart({ ...base, nowMs: 60_000 }).code).toBe('pemanasan'); });
  it('menahan saat RAM sesak (render 3D berat)', () => { expect(decideStart({ ...base, freeMemMB: 300 }).code).toBe('ram-sesak'); });
  it('menahan saat disk C: nyaris penuh; tanpa data disk tidak menahan', () => { expect(decideStart({ ...base, freeDiskMB: 200 }).code).toBe('disk-sesak'); expect(decideStart({ ...base, freeDiskMB: 5000 }).allow).toBe(true); expect(decideStart({ ...base }).allow).toBe(true); });
  it('menahan bila terlalu banyak konten menunggu owner', () => { expect(decideStart({ ...base, awaitingOwner: 3 }).code).toBe('menunggu-owner'); });
  it('menahan di batas harian', () => { expect(decideStart({ ...base, startedToday: 3 }).code).toBe('batas-harian'); });
  it('dimatikan owner', () => { expect(decideStart({ ...base, settings: { enabled: false } }).code).toBe('dimatikan'); });
  it('pemutus: dua konten berturut-turut terblokir memutus 6 jam', () => { const d = decideStart({ ...base, outcomes: ['ok', 'blocked', 'blocked'] }); expect(d.trip).toBe(true); expect(d.retryAtMs - base.nowMs).toBe(6 * 3_600_000); });
  it('pemutus tidak aktif bila ada yang berhasil di antaranya', () => { expect(breakerShouldTrip(['blocked', 'ok', 'blocked'], 2)).toBe(false); });
  it('pemutus aktif menahan sampai waktunya', () => { expect(decideStart({ ...base, breakerUntilMs: base.nowMs + 1000 }).code).toBe('pemutus'); });
  it('jam tenang melewati tengah malam (WIB)', () => { const q = { from: 23, to: 5 }; const at = (h) => Date.UTC(2026, 10, 12, h - 7, 0, 0); expect(inQuietHours(at(23), q)).toBe(true); expect(inQuietHours(at(3), q)).toBe(true); expect(inQuietHours(at(12), q)).toBe(false); });
  it('mergeSettings memperbaiki nilai rusak', () => { expect(mergeSettings({ maxPerDay: -1 }).maxPerDay).toBe(3); });
});

describe('autonomyGate (I/O)', () => {
  it('menulis settings, status, dan memutus setelah dua blokir', async () => {
    process.env.VITEST = '1'; const { autonomyGate } = await import('../scripts/megaclass/orchestrator.mjs');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mega-auto-'));
    const state = { jobs: [{ id: 'MC-001', phase: 'blocked' }, { id: 'MC-002', phase: 'blocked' }] };
    const d = autonomyGate(state, 10 * 3_600_000, { dir, freeMemMB: 4000, bootMs: 0 });
    expect(d.trip).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dir, 'status.json'), 'utf8')).code).toBe('pemutus');
    expect(JSON.parse(readFileSync(path.join(dir, 'breaker.json'), 'utf8')).resetAfterCount).toBe(2);
    expect(JSON.parse(readFileSync(path.join(dir, 'settings.json'), 'utf8')).maxPerDay).toBe(3);
  });
});
