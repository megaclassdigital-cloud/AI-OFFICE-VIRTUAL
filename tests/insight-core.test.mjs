import { describe, it, expect } from 'vitest';
import { readiness, buildDigest, parseDirectives, directiveBlock, checkProposal, nextStep, PROPOSAL_SECTIONS } from '../scripts/insight/insight-core.mjs';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const posts = Array.from({ length: 12 }, (_, i) => ({ title: `post ${i}`, dateText: 'Nov 26', views: 100 + i, likes: i, comments: 0 }));
const row = (at) => ({ key: 'edukasiai:tiktok', at, posts });

describe('readiness', () => {
  it('needs three different days of data', () => {
    expect(readiness([row('2026-12-02T01:00:00Z'), row('2026-12-02T02:00:00Z')], NOW).ready).toBe(false);
    expect(readiness(['2026-11-30', '2026-12-01', '2026-12-02'].map((d) => row(`${d}T10:00:00Z`)), NOW).ready).toBe(true);
  });
  it('rejects stale data', () => {
    expect(readiness(['2026-11-27', '2026-11-28', '2026-11-29'].map((d) => row(`${d}T10:00:00Z`)), NOW).ready).toBe(false);
  });
});

describe('digest and directives', () => {
  const { ids, text } = buildDigest({ stats: { 'edukasiai:tiktok': { posts } }, comments: [{ platform: 'tiktok', nickname: 'Budi', text: 'harga berapa?', own: false }] });
  it('labels metrics and leaves out usernames', () => {
    expect(ids.has('ED-TOP1')).toBe(true);
    expect(text).not.toContain('Budi');
  });
  it('accepts only evidenced, allowed, capped lines', () => {
    const comment = [
      'ARAHAN edukasiai: Perbanyak rangkuman 5 berita | bukti: ED-TOP1, ED-MEDIAN',
      'ARAHAN marketing: Tulis artikel harga | bukti: GSC-Q9',
      'ARAHAN marketing: Tawarkan audit gratis | bukti: ED-TOP1',
      ...[1, 2, 3, 4].map((n) => `**ARAHAN megaclassdigital: uji hook ${n} | bukti: ED-TOP2**`),
    ].join('\n');
    const r = parseDirectives(comment, ids);
    expect(r.accepted.map((a) => a.division)).toEqual(['edukasiai', 'megaclassdigital', 'megaclassdigital', 'megaclassdigital']);
    expect(r.rejected).toHaveLength(3);
  });
  it('reaches only its own division and expires', () => {
    const doc = { week: '2026-W49', expiresAt: '2026-12-09T00:00:00Z', items: [{ division: 'marketing', text: 'fokus harga', evidence: ['GSC-Q1'] }] };
    expect(directiveBlock(doc, 'Marketing Mega Class Digital', NOW)).toContain('fokus harga');
    expect(directiveBlock(doc, 'EdukasiAI', NOW)).toBe('');
    expect(directiveBlock(doc, 'Office Mega Class', NOW)).toBe('');
    expect(directiveBlock(doc, 'Marketing Mega Class Digital', Date.parse('2026-12-10T00:00:00Z'))).toBe('');
  });
});

describe('product pipeline', () => {
  const ids = new Set(['ED-TOP1', 'ED-MEDIAN']);
  const full = PROPOSAL_SECTIONS.map((s) => `## ${s}\nisi`).join('\n') + '\n[ED-TOP1] [ED-MEDIAN] Rp 49.000';
  it('requires every section, evidence and a price', () => {
    expect(checkProposal(full, ids).ok).toBe(true);
    expect(checkProposal(full.replace('## Risiko', '## Lain'), ids).ok).toBe(false);
    expect(checkProposal(full.replace('[ED-MEDIAN]', ''), ids).ok).toBe(false);
    expect(checkProposal(full.replace('Rp 49.000', 'murah'), ids).ok).toBe(false);
  });
  it('meets first, then proposes only when nothing is waiting', () => {
    const ready = { ready: true };
    expect(nextStep({}, { nowMs: NOW, ready, products: [] }).action).toBe('meeting');
    expect(nextStep({ meetingWeek: '2026-W49' }, { nowMs: NOW, ready, products: [] }).action).toBe('product');
    expect(nextStep({ meetingWeek: '2026-W49' }, { nowMs: NOW, ready, products: [{ status: 'diajukan' }] }).action).toBe('wait');
    expect(nextStep({}, { nowMs: NOW, ready: { ready: false, reason: 'x' }, products: [] }).action).toBe('wait');
  });
});
