import { describe, it, expect, beforeAll, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fitCaption, canPublish, composeCaption, packageHash, validatePackage, nextPublication, latestDecision, ctaLine, mergeSettings } from '../scripts/megaclass/publish-core.mjs';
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
    expect(ctaLine(plan(), config, 'MC-001')).toBe(''); // tanpa link wa.me di caption (terasa spam)
    expect(ctaLine(plan({ cta: 'web' }), config, 'MC-001')).toBe('Info lengkap: https://megaclassdigital.com');
    expect(ctaLine(plan({ cta: 'none' }), config, 'MC-001')).toBe('');
    const c = composeCaption({ brief, plan: plan(), config });
    expect(c.captionFull).toContain(brief.design.caption); expect(c.captionFull).not.toMatch(/wa\.me|WhatsApp:/); expect(c.hashtags.length).toBeLessThanOrEqual(5); expect(c.hashtags[0]).toMatch(/^#/);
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
    const pkg = gate.buildPackage('MC-001'); expect(pkg.ok).toBe(true); expect(pkg.captionFull).not.toContain('wa.me');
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

describe('kuota mingguan campuran desain + video (minVideoPerWeek)', () => {
  const mk = (id, format, platforms) => plan({ id, format, platforms, status: 'disetujui' });
  const items = [mk('MC-101', 'carousel', ['instagram']), mk('MC-102', 'single-design', ['instagram']), mk('MC-103', 'carousel', ['instagram']), mk('MC-104', 'video-faceless', ['tiktok'])];
  const dec = items.map((i) => ({ ...approve('h'), id: i.id, platforms: i.platforms }));
  const hashes = Object.fromEntries(items.map((i) => [i.id, 'h']));
  const posted = (id, platform, n) => ({ mode: 'live', status: 'diposting', content: id, platform, at: new Date(NOW - n * 48 * H).toISOString() });
  const next = (ledger, settings) => nextPublication({ items, decisions: dec, hashes, ledger, settings: { ...live, ...settings }, nowMs: NOW }).job;
  it('target 2 video: desain ke-3 ditahan, video diteruskan', () => {
    const l = [posted('MC-101', 'instagram', 0.2), { ...posted('MC-102', 'instagram', 0.1) }];
    const j = next(l, { minVideoPerWeek: 2, minGapHours: 0, maxPerDayPerPlatform: 9 });
    expect(j?.id).toBe('MC-104');
  });
  it('bawaan (1 video): dua desain boleh lebih dulu, desain ke-4 menunggu video', () => {
    const l = [posted('MC-101', 'instagram', 0.3), posted('MC-102', 'instagram', 0.2), posted('MC-103', 'instagram', 0.1)];
    expect(next(l, { minGapHours: 0, maxPerDayPerPlatform: 9 })?.id).toBe('MC-104');
  });
});

describe('paket video: narasi dan kenyaringan', () => {
  const cfg = { publish: { captionMax: { tiktok: 2200 } } }; const p = { format: 'video-faceless', platforms: ['tiktok'] };
  const v = (o) => ({ slides: [], video: { file: 'MC-009-9x16.mp4', bytes: 3_000_000, audio: true, ...o } });
  it('narrated=false atau mean sangat senyap ditolak; data lama lolos', () => {
    expect(validatePackage({ plan: p, media: v({ narrated: false }), captionFull: 'isi', config: cfg }).join()).toMatch(/tanpa narasi/);
    expect(validatePackage({ plan: p, media: v({ meanDb: -52 }), captionFull: 'isi', config: cfg }).join()).toMatch(/senyap/);
    expect(validatePackage({ plan: p, media: v({ narrated: true, meanDb: -18 }), captionFull: 'isi', config: cfg })).toEqual([]);
    expect(validatePackage({ plan: p, media: v({}), captionFull: 'isi', config: cfg })).toEqual([]);
  });
});

describe('satu konten untuk tiga platform (instagram, tiktok, threads)', () => {
  const ALL = ['instagram', 'tiktok', 'threads'];
  const s3 = { paused: false, minGapHours: 0, maxPerDayPerPlatform: 9, platforms: { instagram: { live: true }, tiktok: { live: true }, threads: { live: true } } };
  const mkc = (id, format = 'carousel') => plan({ id, format, platforms: ALL, status: 'disetujui' });
  const items = [mkc('MC-201'), mkc('MC-202', 'video-faceless')];
  const dec = items.map((i) => ({ ...approve('h'), id: i.id, platforms: ALL })); const hashes = { 'MC-201': 'h', 'MC-202': 'h' };
  const post = (id, platform, n = 0.1) => ({ mode: 'live', status: 'diposting', content: id, platform, at: new Date(NOW - n * H).toISOString() });
  const next = (ledger, o = {}) => nextPublication({ items, decisions: dec, hashes, ledger, settings: { ...s3, ...o }, nowMs: NOW }).job;
  it('konten yang sudah tayang di satu platform menyelesaikan dua platform lain lebih dulu', () => {
    const j = next([post('MC-201', 'instagram')]);
    expect(j.id).toBe('MC-201'); expect(['tiktok', 'threads']).toContain(j.platform);
  });
  it('kuota mingguan dihitung per konten, bukan per posting: 3 posting satu konten = 1', () => {
    const l = [post('MC-201', 'instagram', 3), post('MC-201', 'tiktok', 2)];
    expect(canPublish({ settings: { ...s3, maxPerWeek: 2 }, platform: 'threads', content: 'MC-201', hash: 'h', decision: approve('h', { id: 'MC-201', platforms: ALL }), ledger: l, nowMs: NOW }).reasons).toEqual([]);
    const full = [post('MC-201', 'instagram', 3), post('MC-203', 'instagram', 2)];
    expect(canPublish({ settings: { ...s3, maxPerWeek: 2 }, platform: 'tiktok', content: 'MC-202', hash: 'h', decision: approve('h', { id: 'MC-202', platforms: ALL }), ledger: full, nowMs: NOW }).reasons.join()).toMatch(/kuota minggu ini penuh \(2\/2 konten\)/);
  });
  it('threads diatur seperti platform lain: saklar live dan batas 500 karakter', () => {
    expect(canPublish({ settings: { paused: false, platforms: { instagram: { live: true } } }, platform: 'threads', content: 'MC-201', hash: 'h', decision: approve('h', { id: 'MC-201', platforms: ALL }), ledger: [], nowMs: NOW }).reasons.join()).toMatch(/saklar live threads/);
    const t = fitCaption('Kalimat satu. '.repeat(80), 'Chat WhatsApp: https://wa.me/x', ['#a', '#b', '#c'], 500);
    expect(t.length).toBeLessThanOrEqual(500); expect(t).toContain('Chat WhatsApp: https://wa.me/x');
    const cap = composeCaption({ brief, plan: plan({ id: 'MC-201', platforms: ALL }), config: { ...config, publish: { ...config.publish, captionMax: { ...config.publish.captionMax, threads: 500 } } } });
    expect(cap.captionThreads.length).toBeLessThanOrEqual(500);
  });
  it('video MP4 boleh ke semua platform; WebM hanya ke tiktok', () => {
    const cfg = { publish: { captionMax: { tiktok: 2200, instagram: 2200, threads: 500 } } };
    const m = (file) => ({ slides: [], video: { file, bytes: 3_000_000, audio: true } });
    expect(validatePackage({ plan: { format: 'video-faceless', platforms: ALL }, media: m('MC-202-9x16.mp4'), captionFull: 'isi', config: cfg })).toEqual([]);
    expect(validatePackage({ plan: { format: 'video-faceless', platforms: ALL }, media: m('video.webm'), captionFull: 'isi', config: cfg }).join()).toMatch(/WebM hanya boleh ke TikTok/);
    expect(validatePackage({ plan: { format: 'video-faceless', platforms: ['tiktok'] }, media: m('video.webm'), captionFull: 'isi', config: cfg })).toEqual([]);
  });
  it('hash lama (tanpa threads) tidak berubah oleh captionThreads', () => {
    const a = packageHash({ captionFull: 'x', fingerprint: 'f', format: 'carousel', platforms: ['instagram'] });
    expect(packageHash({ captionFull: 'x', fingerprint: 'f', format: 'carousel', platforms: ['instagram'], captionThreads: 'y' })).toBe(a);
  });
});

// Admin Publikasi terstruktur (14 Nov 2026): paket atomik, kalender mingguan tetap, urutan approve. Setara EdukasiAI + kalender.
describe('jadwal terstruktur: paket atomik + kalender', async () => {
  const { weekCalendar, slotOpenMs, weekKey } = await import('../scripts/megaclass/publish-core.mjs');
  const ALL = ['instagram', 'tiktok', 'threads'];
  const cal = [{ day: 1, time: '19:00', group: 'desain' }, { day: 3, time: '19:00', group: 'video' }, { day: 5, time: '19:00', group: 'desain' }, { day: 0, time: '19:00', group: 'video' }];
  const S = { paused: false, platforms: { instagram: { live: true }, tiktok: { live: true }, threads: { live: true } }, minGapHours: 20, maxPerDayPerPlatform: 1, maxPerWeek: 4, calendar: cal, utcOffsetMinutes: 420 };
  const item = (id, format = 'carousel') => plan({ id, format, platforms: ALL, status: 'disetujui' });
  const dec = (id, at) => ({ id, decision: 'approve', hash: 'h-' + id, at, platforms: ALL });
  const hashes = (...ids) => Object.fromEntries(ids.map((i) => [i, 'h-' + i]));
  const wib = (iso) => Date.parse(iso + '+07:00'); // Senin 9 Nov 2026 = awal minggu
  const base = (extra = {}) => ({ items: [item('A'), item('B', 'video-faceless'), item('C')], decisions: [dec('A', '2026-11-05T00:00:00Z'), dec('B', '2026-11-06T00:00:00Z'), dec('C', '2026-11-07T00:00:00Z')], hashes: hashes('A', 'B', 'C'), ledger: [], settings: S, nowMs: wib('2026-11-09T20:00:00'), ...extra });
  const posted = (content, platform, iso) => ({ mode: 'live', status: 'diposting', content, platform, at: new Date(wib(iso)).toISOString() });

  it('sebelum slot dibuka tidak ada yang tayang; slot terbuka memakai konten dari kelompok slot', () => {
    expect(nextPublication(base({ nowMs: wib('2026-11-09T18:59:00') })).job).toBeNull();
    expect(nextPublication(base({ nowMs: wib('2026-11-09T18:59:00') })).blocked[0].reasons.join()).toMatch(/menunggu slot 1\/4: Sen 19:00 \(desain\)/);
    expect(nextPublication(base()).job).toMatchObject({ id: 'A', platform: 'instagram' }); // desain pertama = yang paling dulu di-approve
  });
  it('paket atomik: A selesai di tiga platform berurutan sebelum konten lain boleh mulai', () => {
    let ledger = []; const order = [];
    for (let i = 0; i < 5; i++) { const r = nextPublication(base({ ledger, nowMs: wib('2026-11-09T20:00:00') + i * 120_000 })); if (!r.job) break; order.push(r.job.id + ':' + r.job.platform); ledger = [...ledger, posted(r.job.id, r.job.platform, '2026-11-09T20:00:00')]; }
    expect(order).toEqual(['A:instagram', 'A:tiktok', 'A:threads']);
  });
  it('konten berjalan tidak bisa disalip walau platform berikutnya tertahan', () => {
    const r = nextPublication(base({ ledger: [posted('A', 'instagram', '2026-11-09T20:00:00')], settings: { ...S, platforms: { ...S.platforms, tiktok: { live: false } } } }));
    expect(r.job).toBeNull(); expect(r.blocked[0]).toMatchObject({ id: 'A', platform: 'tiktok' });
  });
  it('slot berikutnya (Rabu, video) menunggu harinya, lalu memilih video', () => {
    const full = [posted('A', 'instagram', '2026-11-09T20:00:00'), posted('A', 'tiktok', '2026-11-09T20:02:00'), posted('A', 'threads', '2026-11-09T20:04:00')];
    expect(nextPublication(base({ ledger: full, nowMs: wib('2026-11-10T12:00:00') })).job).toBeNull();
    expect(nextPublication(base({ ledger: full, nowMs: wib('2026-11-11T19:00:00') })).job).toMatchObject({ id: 'B' });
  });
  it('kalender penuh = tidak ada posting lagi minggu ini', () => {
    const ids = ['A', 'B', 'C', 'D']; const ledger = ids.map((id, i) => posted(id, 'instagram', `2026-11-${['09', '11', '13', '15'][i]}T20:00:00`));
    const r = nextPublication({ ...base({ nowMs: wib('2026-11-15T21:00:00') }), items: [...base().items, item('E')], decisions: [...base().decisions, dec('E', '2026-11-08T00:00:00Z')], hashes: hashes('A', 'B', 'C', 'E'), ledger: [...ledger, ...ids.map((id, i) => posted(id, 'tiktok', `2026-11-${['09', '11', '13', '15'][i]}T20:05:00`)), ...ids.map((id, i) => posted(id, 'threads', `2026-11-${['09', '11', '13', '15'][i]}T20:10:00`))] });
    expect(r.job).toBeNull();
  });
  it('tanpa konten kelompok slot, kelompok lain tetap dipakai (tidak macet)', () => {
    const r = nextPublication(base({ items: [item('B', 'video-faceless')], decisions: [dec('B', '2026-11-06T00:00:00Z')], hashes: hashes('B') }));
    expect(r.job).toMatchObject({ id: 'B' });
  });
  it('platform macet (3x gagal) dilewati dan dilaporkan; konten lain tidak tersumbat', () => {
    const fails = [1, 2, 3].map((i) => ({ mode: 'live', status: 'gagal', content: 'A', platform: 'instagram', at: new Date(wib('2026-11-09T19:0' + i + ':00')).toISOString() }));
    const r = nextPublication(base({ ledger: fails }));
    expect(r.blocked.some((b) => b.id === 'A' && /macet/.test(b.reasons.join()))).toBe(true); expect(r.job).toMatchObject({ id: 'A', platform: 'tiktok' });
  });
  it('sisa platform paket lama (TikTok/Threads) tidak memakan slot minggu baru; video tetap dapat slot Rabu', () => {
    // A dimulai minggu lalu (Instagram), TikTok+Threads baru selesai Senin-Selasa minggu ini: slot minggu ini masih kosong semua.
    const carry = [posted('A', 'instagram', '2026-11-04T20:00:00'), posted('A', 'tiktok', '2026-11-09T20:00:00'), posted('A', 'threads', '2026-11-10T20:00:00')];
    const r = nextPublication(base({ ledger: carry, items: [item('B', 'video-faceless'), item('C')], decisions: [dec('B', '2026-11-06T00:00:00Z'), dec('C', '2026-11-07T00:00:00Z')], hashes: hashes('B', 'C'), nowMs: wib('2026-11-11T19:30:00') }));
    expect(r.job).toBeTruthy(); // slot 1 (Sen, desain) sudah lewat dan kosong: konten desain C mulai lebih dulu
    expect(r.blocked.some((b) => /kalender minggu ini penuh/.test(b.reasons.join()))).toBe(false);
    const w = weekCalendar({ items: base().items, ledger: carry, settings: S, nowMs: wib('2026-11-11T20:00:00') });
    expect(w.map((x) => x.state)).toEqual(['terbuka', 'terbuka', 'menunggu', 'menunggu']);
  });
  it('kuota mingguan menghitung konten yang mulai minggu ini, bukan sisa paket lama', () => {
    const carry = [posted('A', 'instagram', '2026-11-04T20:00:00'), posted('A', 'tiktok', '2026-11-09T20:00:00')];
    const g = canPublish({ settings: S, platform: 'threads', content: 'A', hash: 'h-A', decision: dec('A', '2026-11-05T00:00:00Z'), ledger: carry, nowMs: wib('2026-11-11T20:00:00') });
    expect(g.ok).toBe(true);
  });
  it('weekCalendar: slot terisi, terbuka, menunggu', () => {
    const ledger = [posted('A', 'instagram', '2026-11-09T20:00:00')];
    const w = weekCalendar({ items: base().items, ledger, settings: S, nowMs: wib('2026-11-11T20:00:00') });
    expect(w.map((x) => x.state)).toEqual(['terisi', 'terbuka', 'menunggu', 'menunggu']); expect(w[0].content).toBe('A'); expect(w[1].dayName).toBe('Rab');
    expect(slotOpenMs(weekKey(wib('2026-11-11T20:00:00')), cal[3])).toBe(wib('2026-11-15T19:00:00'));
  });
});
