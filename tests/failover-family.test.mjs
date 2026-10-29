import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { blockFamilyIds, pickEntry, returnTarget, lockIsLive } from '../scripts/manager-failover.mjs';

const chain = [
  { id: 'chatgpt', adapterType: 'codex_local' },
  { id: 'claude', adapterType: 'claude_local' },
  { id: 'claude-haiku', adapterType: 'claude_local' },
  { id: 'gemini', adapterType: 'gemini_local' },
];

describe('blockFamilyIds', () => {
  it('limit akun Claude memblokir semua entri claude_local, bukan satu', () => {
    const ids = blockFamilyIds(chain, chain[1], "You've hit your weekly limit · resets Oct 28, 7pm");
    expect(ids.sort()).toEqual(['claude', 'claude-haiku']);
  });
  it('pesan limit khusus model hanya memblokir entri itu', () => {
    expect(blockFamilyIds(chain, chain[1], 'Sonnet weekly limit reached')).toEqual(['claude']);
  });
  it('adapter non-langganan (gemini/opencode) hanya memblokir dirinya', () => {
    expect(blockFamilyIds(chain, chain[3], 'You exceeded your current quota')).toEqual(['gemini']);
  });
  it('galat bukan-limit tidak meluas', () => {
    expect(blockFamilyIds(chain, chain[1], 'overloaded')).toEqual(['claude']);
  });
});

describe('cadangan dan pemulihan', () => {
  const now = 1_000_000;
  it('saat Claude diblokir sekeluarga, cadangan berikutnya adalah Gemini', () => {
    const blocked = { claude: now + 1000, 'claude-haiku': now + 1000 };
    expect(pickEntry({ chain: chain.slice(1), blocked, nowMs: now, exclude: 'claude' }).id).toBe('gemini');
  });
  it('setelah blokir berakhir agent kembali ke entri prioritas', () => {
    const t = returnTarget({ chain: chain.slice(1), currentIdx: 2, blocked: { claude: now - 1 }, nowMs: now, activeProviders: [], exclusive: [] });
    expect(t.id).toBe('claude');
  });
});

describe('semua agent punya cadangan', () => {
  it('setiap rantai di agent-models.json berisi minimal 3 model dan >1 penyedia/model berbeda', () => {
    const cfg = JSON.parse(readFileSync(new URL('../divisions/edukasiai/agent-models.json', import.meta.url), 'utf8'));
    for (const [name, ch] of Object.entries(cfg.agents)) {
      expect(ch.length, name).toBeGreaterThanOrEqual(3);
      expect(new Set(ch.map((e) => e.id)).size, name).toBe(ch.length);
    }
  });
});

describe('lockIsLive (PID Windows dipakai ulang)', () => {
  const alive = () => true; const now = 1_000_000;
  it('kunci basi: PID hidup tetapi detak lama atau milik PID lain -> tidak hidup', () => {
    expect(lockIsLive({ lockPid: 12900, hbPid: 12900, hbAtMs: now - 3 * 3600_000, nowMs: now, alive })).toBe(false);
    expect(lockIsLive({ lockPid: 12900, hbPid: 777, hbAtMs: now - 1000, nowMs: now, alive })).toBe(false);
  });
  it('watcher sungguhan: PID hidup, detak segar, PID sama -> hidup', () => {
    expect(lockIsLive({ lockPid: 12900, hbPid: 12900, hbAtMs: now - 30_000, nowMs: now, alive })).toBe(true);
  });
  it('PID mati -> tidak hidup', () => {
    expect(lockIsLive({ lockPid: 12900, hbPid: 12900, hbAtMs: now - 1000, nowMs: now, alive: () => false })).toBe(false);
  });
});
