import { describe, it, expect, beforeAll, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canPublish, composeCaption, packageHash, validatePackage, nextPublication, latestDecision, ctaLine, mergeSettings } from '../scripts/megaclass/publish-core.mjs';
import { loadConfig } from '../scripts/megaclass/checks.mjs';

const GATE_DIR = vi.hoisted(() => { const fs = require('node:fs'); const os = require('node:os'); const p = require('node:path'); const d = fs.mkdtempSync(p.join(os.tmpdir(), 'mc-gate-')); process.env.AAO_MEGACLASS_DIR = d; return d; });
const config = loadConfig();
const brief = JSON.parse(readFileSync(new URL('../fixtures/megaclass/brief.json', import.meta.url), 'utf8'));
const plan = (o = {}) => ({ id: 'MC-001', week: '2026-W46', platforms: ['tiktok'], funnel: 'bofu', segment: 'umum', angle: 'biaya-sebenarnya', format: 'carousel', style: 'lead', cta: 'wa', hypothesis: 'Kami yakin cerita biaya website sebenarnya menghasilkan lead lebih banyak karena harga tersembunyi ditakuti.', ...o });
const H = 3_600_000; const NOW = Date.parse('2026-11-10T03:00:00Z');
const live = { paused: false, platforms: { tiktok: { live: true }, instagram: { live: true } } };
const approve = (hash, extra = {}) => ({ id: 'MC-001', decision: 'approve', hash, at: '2026-11-09T00:00:00Z', platforms: ['tiktok', 'instagram'], ...extra });

describe('caption dan paket', () => {
  it('CTA dipasang kode: wa berkode MC-n, web, follow; caption + hashtag maksimal', () => {
    expect(ctaLine(plan(), config, 'MC-001')).toMatch(/^Chat WhatsApp: https:\/\/wa\.me\/628987633469\?text=.*MC-001/);
    expect(ctaLine(plan({ cta: 'web' }), config, 'MC-001')).toBe('Info lengkap: https://megaclassdigital.com');
    expect(ctaLine(plan({ cta: 'none' }), config, 'MC-001')).toBe('');
    const c = composeCaption({ brief, plan: plan(), config });
    expect(c.captionFull).toContain(brief.design.caption); expect(c.captionFull).toContain('wa.me/'); expect(c.hashtags.length).toBeLessThanOrEqual(5); expect(c.hashtags[0]).toMatch(/^#/);
  });
  it('validasi media: ukuran PNG, jumlah gambar, video, batas caption, video ke Instagram', () => {
    const slide = (n, w = 1080, h = 1350) => ({ name: n, size: { w, h } }); const cap = 'caption';
    expect(validatePackage({ plan: plan(), media: { slides: [slide('a'), slide('b'), slide('c')] }, captionFull: cap, config })).toEqual([]);
    expect(validatePackage({ plan: plan(), media: { slides: [slide('a'), slide('b')] }, captionFull: cap, config }).join()).toMatch(/jumlah gambar/);
    expect(validatePackage({ plan: plan(), media: { slides: [slide('a', 1080, 1080), slide('b'), slide('c')] }, captionFull: cap, config }).join()).toMatch(/1080x1080/);
    expect(validatePackage({ plan: plan({ format: 'single-design' }), media: { slides: [slide('a')] }, captionFull: cap, config })).toEqual([]);
    expect(validatePackage({ plan: plan(), media: { slides: [slide('a'), slide('b'), slide('c')] }, captionFull: 'x'.repeat(2300), config }).join()).toMatch(/melebihi batas/);
    const v = plan({ format: 'video-faceless' });
    expect(validatePackage({ plan: v, media: { slides: [], video: { bytes: 5, file: 'video.webm' } }, captionFull: cap, config }).join()).toMatch(/video tidak ada/);
    expect(validatePackage({ plan: v, media: { slides: [], video: { bytes: 90_000, file: 'video.webm' } }, captionFull: cap, config })).toEqual([]);
    expect(validatePackage({ plan: plan({ format: 'video-faceless', platforms: ['instagram'] }), media: { slides: [], video: { bytes: 90_000, file: 'video.webm' } }, captionFull: cap, config }).join()).toMatch(/Instagram/);
  });
  it('hash berubah bila caption, render, format, atau platform berubah', () => {
    const base = { captionFull: 'a', fingerprint: 'f', format: 'carousel', platforms: ['tiktok', 'instagram'] };
    const h = packageHash(base);
    expect(packageHash({ ...base, platforms: ['instagram', 'tiktok'] })).toBe(h);
    for (const ch of [{ captionFull: 'b' }, { fingerprint: 'g' }, { format: 'single-design' }, { platforms: ['tiktok'] }]) expect(packageHash({ ...base, ...ch })).not.toBe(h);
  });
});

describe('pagar posting (canPublish)', () => {
  const ok = (o = {}) => canPublish({ settings: live, platform: 'tiktok', content: 'MC-001', hash: 'h1', decision: approve('h1'), ledger: [], nowMs: NOW, ...o });
  it('semua pagar lolos', () => expect(ok()).toEqual({ ok: true, reasons: [] }));
  it('default: dijeda dan live mati → tidak posting apa pun', () => { const r = ok({ settings: {} }); expect(r.ok).toBe(false); expect(r.reasons.join()).toMatch(/dijeda/); expect(r.reasons.join()).toMatch(/saklar live/); expect(mergeSettings().paused).toBe(true); });
  it('tanpa approve, ditolak, hash berubah, platform tidak disetujui', () => {
    expect(ok({ decision: null }).reasons.join()).toMatch(/belum di-approve/);
    expect(ok({ decision: approve('h1', { decision: 'reject' }) }).reasons.join()).toMatch(/menolak/);
    expect(ok({ hash: 'h2' }).reasons.join()).toMatch(/hash tidak cocok/);
    expect(ok({ decision: approve('h1', { platforms: ['instagram'] }) }).reasons.join()).toMatch(/tidak menyetujui platform tiktok/);
  });
  it('tidak pernah dobel: diposting, sedang diposting, atau tidak pasti memblokir; dry-run tidak', () => {
    for (const status of ['diposting', 'sedang_diposting', 'tidak_pasti']) expect(ok({ ledger: [{ content: 'MC-001', platform: 'tiktok', mode: 'live', status, at: '2026-11-01T00:00:00Z' }] }).reasons.join()).toMatch(/sudah/);
    expect(ok({ ledger: [{ content: 'MC-001', platform: 'tiktok', mode: 'dry', status: 'dry_ok', at: new Date(NOW - H).toISOString() }] }).ok).toBe(true);
    expect(ok({ ledger: [{ content: 'MC-001', platform: 'tiktok', mode: 'live', status: 'gagal', at: new Date(NOW - H).toISOString() }] }).ok).toBe(true);
  });
  it('jeda 2 hari dan batas harian per platform', () => {
    const last = (h) => [{ content: 'MC-009', platform: 'tiktok', mode: 'live', status: 'diposting', at: new Date(NOW - h * H).toISOString() }];
    expect(ok({ ledger: last(20) }).reasons.join()).toMatch(/jeda belum terpenuhi/);
    expect(ok({ ledger: last(45) }).ok).toBe(true);
    expect(ok({ ledger: [{ content: 'MC-009', platform: 'instagram', mode: 'live', status: 'diposting', at: new Date(NOW - H).toISOString() }] }).ok).toBe(true); // platform lain tidak menghalangi
    expect(ok({ settings: { ...live, minGapHours: 1 }, ledger: last(2) }).reasons.join()).toMatch(/batas harian/);
  });
});

describe('nextPublication', () => {
  const items = [plan({ id: 'MC-002', status: 'disetujui' }), plan({ id: 'MC-001', status: 'disetujui' }), plan({ id: 'MC-003', status: 'menunggu' })];
  const dec = [approve('h1'), { ...approve('h2'), id: 'MC-002' }];
  it('urut kode, hanya yang di-approve dan hash cocok; penahan dilaporkan', () => {
    const r = nextPublication({ items, decisions: dec, hashes: { 'MC-001': 'h1', 'MC-002': 'h2' }, ledger: [], settings: live, nowMs: NOW });
    expect(r.job).toMatchObject({ id: 'MC-001', platform: 'tiktok' });
    const r2 = nextPublication({ items, decisions: dec, hashes: { 'MC-001': 'x', 'MC-002': 'h2' }, ledger: [], settings: live, nowMs: NOW });
    expect(r2.job.id).toBe('MC-002'); expect(r2.blocked[0]).toMatchObject({ id: 'MC-001' });
    expect(nextPublication({ items, decisions: [], hashes: {}, ledger: [], settings: live, nowMs: NOW }).job).toBeNull();
    expect(latestDecision([{ id: 'a', decision: 'approve', at: '1' }, { id: 'a', decision: 'reject', at: '2' }], 'a').decision).toBe('reject');
  });
});

describe('gerbang owner (berkas)', () => {
  let gate; let store; let dir;
  const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  beforeAll(async () => {
    dir = GATE_DIR;
    store = await import('../scripts/megaclass/plan-store.mjs'); gate = await import('../scripts/megaclass/owner-gate.mjs');
    expect(store.savePlan([plan({ status: 'menunggu' })]).saved).toBe(true);
    const rd = path.join(dir, 'runs', 'MC-001', 'render'); mkdirSync(rd, { recursive: true });
    for (const n of ['slide-01.png', 'slide-02.png', 'slide-03.png']) writeFileSync(path.join(rd, n), png(1080, 1350));
    writeFileSync(path.join(rd, 'render-result.json'), JSON.stringify({ ok: true, fingerprint: 'fp1', files: ['slide-01.png'], warnings: ['catatan kode'] }));
    writeFileSync(path.join(dir, 'runs', 'MC-001', 'brief.json'), JSON.stringify(brief));
  });
  it('approve mencatat hash paket dan mengubah status; reject/revise tercatat', () => {
    const pkg = gate.buildPackage('MC-001'); expect(pkg.ok).toBe(true); expect(pkg.captionFull).toContain('wa.me');
    const r = gate.recordDecision({ id: 'MC-001', decision: 'approve' }); expect(r.ok).toBe(true); expect(r.record.hash).toBe(pkg.hash); expect(r.record.platforms).toEqual(['tiktok']);
    expect(store.readPlan()[0].status).toBe('disetujui');
    const q = gate.ownerQueue(); expect(q[0]).toMatchObject({ id: 'MC-001', status: 'disetujui', ok: true }); expect(q[0].decision.current).toBe(true);
    // paket berubah (render baru) → keputusan lama tidak lagi berlaku
    writeFileSync(path.join(dir, 'runs', 'MC-001', 'render', 'render-result.json'), JSON.stringify({ ok: true, fingerprint: 'fp2', files: [] }));
    expect(gate.ownerQueue()[0].decision.current).toBe(false);
  });
  it('approve ditolak bila paket tidak layak atau konten belum menunggu; revisi wajib catatan', () => {
    expect(gate.recordDecision({ id: 'MC-404', decision: 'approve' }).ok).toBe(false);
    expect(gate.recordDecision({ id: 'MC-001', decision: 'revise' }).error).toMatch(/catatan/);
    expect(gate.recordDecision({ id: 'MC-001', decision: 'revise', note: 'ganti judul slide 2', to: 'designer' }).record.to).toBe('designer');
    store.setPlanStatus('MC-001', 'produksi');
    expect(gate.recordDecision({ id: 'MC-001', decision: 'approve' }).error).toMatch(/hanya yang menunggu/);
    store.setPlanStatus('MC-001', 'menunggu'); writeFileSync(path.join(dir, 'runs', 'MC-001', 'render', 'slide-03.png'), png(1000, 1000));
    expect(gate.recordDecision({ id: 'MC-001', decision: 'approve' }).error).toMatch(/1000x1000/);
    expect(gate.recordDecision({ id: 'MC-001', decision: 'reject', note: 'tidak cocok' }).ok).toBe(true); expect(store.readPlan()[0].status).toBe('ditolak');
  });
});
