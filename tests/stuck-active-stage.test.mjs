import { describe, it, expect } from 'vitest';
import { LIMITS, newJob, step } from '../scripts/orchestrator-core.mjs';
import { agentsToHeal } from '../scripts/sustain-core.mjs';

const T0 = 1_000_000_000;
const MIN = 60_000;

describe('jam tahap tidak boleh di masa depan (EDU-276: batas waktu tidak pernah menyala)', () => {
  const running = () => ({ ...newJob({ masterIssueId: 'm', identifier: 'EDU-9', nowMs: T0 }), phase: 'running', stageIndex: 4, stageIssueId: 's', stageStartedMs: T0 + 3 * 86_400_000, lastTickMs: T0 });
  it('jam di masa depan dikunci ke sekarang, lalu batas waktu tahap berlaku normal', () => {
    let r = step(running(), { stage: { status: 'in_progress' }, nowMs: T0 + MIN });
    expect(r.job.stageStartedMs).toBe(T0 + MIN);
    r = step(r.job, { stage: { status: 'in_progress' }, nowMs: T0 + MIN + LIMITS.stageTimeoutMs + 1000 });
    expect(r.actions.map((a) => a.type)).toContain('block');
  });
  it('saat offline jam tetap digeser maju (perilaku lama tidak berubah)', () => {
    const j = { ...running(), stageStartedMs: T0 };
    expect(step(j, { offline: true, nowMs: T0 + 5 * MIN }).job.stageStartedMs).toBe(T0 + 5 * MIN);
  });
});

describe('agentsToHeal: agen aktif yang error lama dipulihkan (EDU-276: QA error, tahap menunggu selamanya)', () => {
  const now = T0;
  const ag = (name, minAgo) => ({ name, status: 'error', lastHeartbeatAt: new Date(now - minAgo * MIN).toISOString() });
  it('agen aktif yang baru gagal dibiarkan; yang error sudah lama dipulihkan', () => {
    expect(agentsToHeal({ agents: [ag('QA', 5)], activeAgentName: 'QA', nowMs: now })).toEqual([]);
    expect(agentsToHeal({ agents: [ag('QA', 40)], activeAgentName: 'QA', nowMs: now }).map((a) => a.name)).toEqual(['QA']);
  });
  it('agen non-aktif tetap memakai batas lama (4 menit)', () => {
    expect(agentsToHeal({ agents: [ag('Designer', 5)], activeAgentName: 'QA', nowMs: now }).map((a) => a.name)).toEqual(['Designer']);
  });
});

import { hasCapacity } from '../scripts/orchestrator-core.mjs';
describe('hasCapacity: job yang menunggu jalur tidak menghabiskan slot (EDU-295 tertahan EDU-256/EDU-303)', () => {
  const working = (i) => ({ phase: 'running', stageIndex: i, stageIssueId: 's' + i });
  const waiting = (i) => ({ phase: 'running', stageIndex: i, stageIssueId: 's' + i, laneWait: true });
  it('QA bekerja + dua job menunggu jalur: masih ada kapasitas', () => {
    expect(hasCapacity([working(4), waiting(3), waiting(3)])).toBe(true);
  });
  it('tiga job benar-benar bekerja: penuh', () => {
    expect(hasCapacity([working(4), working(3), working(2)])).toBe(false);
  });
  it('total job hidup tetap dibatasi (2x) supaya tidak menumpuk tanpa batas', () => {
    expect(hasCapacity([working(4), ...Array.from({ length: 5 }, () => waiting(3))])).toBe(false);
  });
});

describe('agentsToHeal: agen paused milik tahap aktif dipulihkan', () => {
  const now = Date.parse('2026-11-01T02:00:00Z');
  const paused = (name) => ({ name, status: 'paused', lastHeartbeatAt: new Date(now - 20 * 60_000).toISOString() });
  it('memulihkan agen tahap aktif yang paused; agen paused lain (dijeda owner) dan QA finalisasi dibiarkan', () => {
    expect(agentsToHeal({ agents: [paused('Designer'), paused('Verifier')], activeAgentName: 'Designer', nowMs: now }).map((a) => a.name)).toEqual(['Designer']);
    expect(agentsToHeal({ agents: [paused('Designer')], activeAgentName: null, nowMs: now })).toEqual([]);
    expect(agentsToHeal({ agents: [paused('QA')], activeAgentName: 'QA', nowMs: now, keepPaused: ['QA'] })).toEqual([]);
  });
});
