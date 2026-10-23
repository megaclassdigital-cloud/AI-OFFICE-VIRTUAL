import { describe, it, expect } from 'vitest';
import { step, HOLD_MAX_MS, HOLD_MAX_AFTER_FALLBACKS_MS } from '../scripts/orchestrator-core.mjs';

// Tahap Designer (index 4 dalam STAGES bila Manager=0) ditahan menunggu gambar asli; gerbang keluaran melapor hold=true.
const running = (extra = {}) => ({ identifier: 'EDU-124', phase: 'running', stageIndex: 3, stageIssueId: 'si', createdMs: 0, stageStartedMs: 1000, planRetries: 0, handledRuns: 0, lastTickMs: 1000, ...extra });
const facts = (nowMs) => ({ nowMs, offline: false, stage: { status: 'in_review', failed: false }, output: { ok: false, hold: true, errors: ['DITAHAN: 1 gambar asli belum bisa diambil'] } });

describe('batas tahan menunggu gambar asli (tidak boleh menunggu selamanya)', () => {
  it('di dalam batas: tetap ditahan, jam tahap dibekukan, hold dicatat sekali', () => {
    const t = 10 * 60_000; const r = step(running(), facts(t));
    expect(r.job.phase).toBe('running'); expect(r.job.assetHeldSince).toBe(t);
    expect(r.actions.filter((a) => a.type === 'holdAssets')).toHaveLength(1);
    expect(r.actions.some((a) => a.type === 'block')).toBe(false);
  });
  it('jatah putaran desain-tanpa-gambar BELUM habis: batas panjang (3 jam)', () => {
    const j = running({ assetHeldSince: 0, holdFallbacks: 1, assetHoldNotified: true });
    expect(step(j, facts(HOLD_MAX_MS - 60_000)).job.phase).toBe('running');
    const over = step(j, facts(HOLD_MAX_MS + 60_000)); expect(over.job.phase).toBe('blocked'); expect(over.actions.find((a) => a.type === 'block').reason).toMatch(/gambar asli tidak kunjung tersedia/);
  });
  it('jatah putaran SUDAH habis (2): batas pendek (30 menit) supaya tidak menunggu diam-diam', () => {
    const j = running({ assetHeldSince: 0, holdFallbacks: 2, assetHoldNotified: true });
    expect(step(j, facts(HOLD_MAX_AFTER_FALLBACKS_MS - 60_000)).job.phase).toBe('running');
    const over = step(j, facts(HOLD_MAX_AFTER_FALLBACKS_MS + 60_000)); expect(over.job.phase).toBe('blocked');
    expect(over.actions.find((a) => a.type === 'block').reason).toMatch(/2 putaran desain tanpa gambar/);
  });
  it('alasan blokir memuat petunjuk tindakan owner', () => {
    const over = step(running({ assetHeldSince: 0, holdFallbacks: 2, assetHoldNotified: true }), facts(HOLD_MAX_AFTER_FALLBACKS_MS + 1));
    expect(over.actions.find((a) => a.type === 'block').reason).toMatch(/workspace\/inbox\/assets/);
  });
});
