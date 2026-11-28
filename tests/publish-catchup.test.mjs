import { test, expect } from 'vitest';
import { canPublish, nextPublication, recoverStale, FAIL_WINDOW_MS, STALE_POSTING_MS } from '../scripts/megaclass/publish-core.mjs';
import { canPostLive } from '../scripts/autopost/guards.mjs';

const now = Date.parse('2026-11-27T12:00:00Z');
const fail = (ago, content = 'X', platform = 'instagram') => ({ mode: 'live', content, platform, status: 'gagal', at: new Date(now - ago).toISOString() });
const settings = { paused: false, platforms: { instagram: { live: true } }, minGapHours: 1 };
const decision = { id: 'X', decision: 'approve', hash: 'h', at: '2026-11-20' };

test('Mega: 3x gagal baru-baru ini ditahan, lalu dicoba lagi setelah 6 jam', () => {
  const run = (ledger) => canPublish({ settings, platform: 'instagram', content: 'X', hash: 'h', decision, ledger, nowMs: now });
  expect(run([fail(3_600_000), fail(3_000_000), fail(2_000_000)]).ok).toBe(false);
  expect(run([1, 2, 3].map((i) => fail(FAIL_WINDOW_MS + i * 60_000))).ok).toBe(true);
  expect(run([fail(60_000)]).reasons).toContain('menunggu coba ulang setelah gagal');
  const old = [1, 2, 3].map((i) => fail(FAIL_WINDOW_MS + i * 60_000));
  const r = nextPublication({ items: [{ id: 'X', status: 'disetujui', format: 'carousel', platforms: ['instagram'] }], decisions: [decision], hashes: { X: 'h' }, ledger: old, settings, nowMs: now });
  expect(r.job).toMatchObject({ id: 'X', platform: 'instagram' });
});

test('posting yang menggantung dipulihkan jadi tidak_pasti', () => {
  const stale = { mode: 'live', content: 'X', platform: 'tiktok', status: 'sedang_diposting', at: new Date(now - STALE_POSTING_MS - 1000).toISOString() };
  const fresh = { ...stale, at: new Date(now - 1000).toISOString() };
  const r = recoverStale([stale, fresh], now);
  expect(r.recovered).toBe(1);
  expect(r.ledger.map((e) => e.status)).toEqual(['tidak_pasti', 'sedang_diposting']);
});

test('EdukasiAI: jatah gagal pulih setelah 6 jam', () => {
  const s = { paused: false, platforms: { instagram: { live: true, maxPerDay: 1 } } };
  const run = (ledger) => canPostLive({ settings: s, platform: 'instagram', content: 'X', ledger, approval: { approved: true, hashMatches: true }, nowMs: now });
  expect(run([fail(3_600_000), fail(3_000_000), fail(2_000_000)]).ok).toBe(false);
  expect(run([1, 2, 3].map((i) => fail(FAIL_WINDOW_MS + i * 60_000))).ok).toBe(true);
});
