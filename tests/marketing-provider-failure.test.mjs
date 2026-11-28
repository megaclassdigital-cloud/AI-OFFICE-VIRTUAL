import { describe, it, expect } from 'vitest';
import { providerFailure } from '../scripts/marketing/orchestrator-core.mjs';

const run = (over) => ({ status: 'failed', startedAt: '2026-11-25T20:10:00Z', contextSnapshot: { issueId: 'a' }, error: "You've hit your usage limit.", ...over });

describe('kegagalan penyedia tidak dihitung sebagai kegagalan tugas', () => {
  it('limit Codex dikenali', () => { expect(providerFailure([run()], 'a')).toBe(true); });
  it('galat tugas biasa tetap dihitung', () => { expect(providerFailure([run({ error: 'agent tidak menulis berkas' })], 'a')).toBe(false); });
  it('run terbaru yang menentukan; tugas lain diabaikan', () => {
    expect(providerFailure([run(), run({ status: 'succeeded', error: null, startedAt: '2026-11-25T21:00:00Z' })], 'a')).toBe(false);
    expect(providerFailure([run()], 'b')).toBe(false);
  });
});
