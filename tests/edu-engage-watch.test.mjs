import { describe, it, expect } from 'vitest';
import { pickAutoApprovals, EDU_ENGAGE } from '../scripts/engagement/edu-engage-watch.mjs';

const NOW = Date.parse('2026-11-19T04:00:00Z');
const q = (o = {}) => ({ commentId: 'c1', state: 'menunggu', platform: 'tiktok', kind: 'pertanyaan', draft: 'Betul, sumbernya ABC News ya.', tone: null, ...o });
describe('pickAutoApprovals', () => {
  it('menyetujui draf aman TikTok dan mencatat by=auto dengan teks draf', () => {
    const r = pickAutoApprovals({ queue: [q()], nowMs: NOW });
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ commentId: 'c1', action: 'approve', by: 'auto', platform: 'tiktok', text: 'Betul, sumbernya ABC News ya.' });
  });
  it('tidak menyetujui keluhan, minat, Instagram, nada serius, draf terlalu panjang, atau yang sudah diputuskan', () => {
    const queue = [q({ commentId: 'a', kind: 'keluhan' }), q({ commentId: 'b', kind: 'minat' }), q({ commentId: 'c', platform: 'instagram' }), q({ commentId: 'd', tone: 'serius' }), q({ commentId: 'e', draft: 'x'.repeat(151) }), q({ commentId: 'f', state: 'siap-kirim' })];
    expect(pickAutoApprovals({ queue, nowMs: NOW })).toEqual([]);
  });
  it('membatasi per ronde dan per hari', () => {
    const many = Array.from({ length: 10 }, (_, i) => q({ commentId: 'm' + i }));
    expect(pickAutoApprovals({ queue: many, nowMs: NOW })).toHaveLength(EDU_ENGAGE.maxPerRound);
    const dec = Array.from({ length: EDU_ENGAGE.maxAutoPerDay - 1 }, (_, i) => ({ by: 'auto', at: '2026-11-19T01:00:00Z', commentId: 'd' + i }));
    expect(pickAutoApprovals({ queue: many, decisions: dec, nowMs: NOW })).toHaveLength(1);
    const kemarin = Array.from({ length: 9 }, () => ({ by: 'auto', at: '2026-11-17T01:00:00Z' }));
    expect(pickAutoApprovals({ queue: many, decisions: kemarin, nowMs: NOW })).toHaveLength(EDU_ENGAGE.maxPerRound);
  });
});

describe('cakupan dan kecepatan deteksi komentar', () => {
  it('membaca TikTok dan Instagram, ronde paling lambat tiap 30 menit', () => {
    expect(EDU_ENGAGE.platforms).toEqual(['tiktok', 'instagram']);
    expect(EDU_ENGAGE.intervalMs).toBeLessThanOrEqual(30 * 60e3);
  });
});
