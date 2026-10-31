import { describe, it, expect } from 'vitest';
import { LIMITS, newJob, step } from '../scripts/orchestrator-core.mjs';

const T0 = 1_000_000;
const running = (stageIndex) => ({ ...newJob({ masterIssueId: 'm1', identifier: 'EDU-9', nowMs: T0 }), phase: 'running', stageIndex, stageIssueId: 's1', stageStartedMs: T0 });

describe('agen menandai tahapnya sendiri terhalang (kasus EDU-295)', () => {
  it('dicoba ulang otomatis dengan tahap baru, tidak langsung memblokir konten', () => {
    const r = step(running(0), { stage: { status: 'blocked' }, nowMs: T0 + 60_000 });
    expect(r.job.phase).toBe('running');
    expect(r.job.selfBlocks).toBe(1);
    expect(r.actions.map((a) => a.type)).toEqual(['retryStage']);
    expect(r.actions[0].reason).toMatch(/1 dari 2/);
  });

  it('setelah jatah habis baru diblokir untuk owner', () => {
    let j = running(0);
    for (let i = 0; i < LIMITS.maxSelfBlockRetries; i++) { j = step(j, { stage: { status: 'blocked' }, nowMs: T0 + (i + 1) * 60_000 }).job; j.stageIssueId = 's' + i; }
    const r = step(j, { stage: { status: 'blocked' }, nowMs: T0 + 10 * 60_000 });
    expect(r.job.phase).toBe('blocked');
    expect(r.actions.find((a) => a.type === 'block').reason).toMatch(/terhalang/);
  });

  it('kegagalan teknis (failed) tidak memakai jalur ini', () => {
    const r = step(running(0), { stage: { status: 'blocked', failed: true, error: 'schema invalid' }, nowMs: T0 + 60_000 });
    expect(r.job.selfBlocks ?? 0).toBe(0);
    expect(r.job.phase).toBe('blocked');
  });
});
