import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { STAGES } from '../scripts/megaclass/pipeline-core.mjs';

// Paperclip palsu: hanya titik akhir yang dipakai orkestrator.
function fakePaperclip() {
  const issues = new Map(); let n = 0;
  const company = { id: 'c1', name: 'Mega Class Digital' };
  const agents = ['Manager', 'Scriptwriter', 'Designer', 'QA'].map((name) => ({ id: 'a-' + name, name, status: 'idle' }));
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x'); const p = u.pathname; const send = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (p === '/api/health') return send({ status: 'ok' });
      if (p === '/api/companies') return send([company]);
      if (p === '/api/companies/c1/agents') return send(agents);
      if (p === '/api/companies/c1/projects') return send([{ id: 'p1', name: 'Konten Terencana' }]);
      if (p === '/api/companies/c1/heartbeat-runs') return send([]);
      if (p === '/api/companies/c1/issues' && req.method === 'POST') { const d = JSON.parse(body); const id = 'i' + (++n); const it = { id, identifier: 'MEG-' + n, status: 'todo', assigneeAgentId: d.assigneeAgentId, title: d.title, description: d.description }; issues.set(id, it); return send(it); }
      let m = p.match(/^\/api\/issues\/([^/]+)$/); if (m) { const it = issues.get(m[1]); if (req.method === 'PATCH') Object.assign(it, JSON.parse(body)); return send(it); }
      if (/^\/api\/issues\/[^/]+\/comments$/.test(p)) return send({ ok: true });
      m = p.match(/^\/api\/agents\/([^/]+)/); if (m) return send(agents.find((a) => a.id === m[1]) ?? {});
      return send({ error: 'tidak ada ' + p }, 404);
    });
  });
  return { srv, issues, last: (stage) => [...issues.values()].filter((i) => i.title.includes(stage)).pop() };
}

const plan = { id: 'MC-001', week: '2026-W46', platforms: ['instagram'], funnel: 'bofu', segment: 'umum', angle: 'biaya-sebenarnya', format: 'carousel', style: 'lead', cta: 'wa', hypothesis: 'Kami yakin cerita biaya website sebenarnya menghasilkan lead lebih banyak karena harga tersembunyi ditakuti.' };
const brief = JSON.parse(readFileSync(new URL('../fixtures/megaclass/brief.json', import.meta.url), 'utf8'));
const designCarousel = { id: 'MC-001', format: 'carousel', colorVariant: 'biru', slides: [
  { template: 'hook', slots: { kicker: 'Biaya website', title: 'Biaya website sebenarnya jarang dibahas di awal' }, emphasis: ['jarang dibahas'], icon: 'alert' },
  { template: 'list', slots: { title: 'Biaya website bukan cuma desain', items: ['Domain dan hosting', 'Revisi desain', 'Perawatan berkala'] }, icon: 'checklist' },
  { template: 'cta', slots: { title: 'Tanya kami untuk rincian biaya yang jelas', body: 'Ceritakan kebutuhan bisnis Anda.' }, icon: 'chat' },
] };

let fp; let dir; let orch;
beforeAll(async () => {
  fp = fakePaperclip(); await new Promise((r) => fp.srv.listen(0, '127.0.0.1', r));
  dir = mkdtempSync(path.join(tmpdir(), 'mc-orch-'));
  process.env.AAO_MEGACLASS_DIR = dir; process.env.AAO_PAPERCLIP_API = `http://127.0.0.1:${fp.srv.address().port}/api`;
  const store = await import('../scripts/megaclass/plan-store.mjs');
  expect(store.savePlan([plan]).saved).toBe(true);
  orch = await import('../scripts/megaclass/orchestrator.mjs');
});
afterAll(() => fp.srv.close());

const put = (file, obj) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(obj)); };
const review = (stage) => { fp.last(stage).status = 'in_review'; };
const planStatus = async () => (await import('../scripts/megaclass/plan-store.mjs')).readPlan()[0].status;

describe('orkestrator Mega Class (Paperclip palsu)', () => {
  it('jalur penuh: scriptwriter → designer → render (kode) → QA → menunggu owner', async () => {
    const f = orch.filesFor('MC-001');
    let s = await orch.once(); expect(s.jobs[0]).toMatchObject({ phase: 'running' }); expect(fp.last('Scriptwriter').description).toMatch(/megaclass-brief/);
    expect(await planStatus()).toBe('produksi');
    // Brief sah → designer
    put(f.brief, brief); review('Scriptwriter'); s = await orch.once(); expect(fp.last('Designer')).toBeTruthy(); expect(fp.last('Designer').description).toMatch(/carousel/);
    // Desain sah → render oleh kode
    put(f.design, designCarousel); review('Designer'); s = await orch.once(); expect(s.jobs[0].phase).toBe('rendering');
    s = await orch.once(); expect(s.jobs[0].phase).toBe('running'); expect(s.jobs[0].stageIndex).toBe(STAGES.indexOf('qa'));
    const rr = JSON.parse(readFileSync(path.join(f.renderDir, 'render-result.json'), 'utf8')); expect(rr.ok).toBe(true); expect(rr.files).toHaveLength(3); expect(existsSync(path.join(f.renderDir, 'contact-sheet.png'))).toBe(true);
    expect(fp.last('QA').description).toMatch(/qa-result\.json/);
    // QA lolos → menunggu owner (BUKAN disetujui)
    put(f.qa, { passed: true, notes: [], llmReview: { textOk: true, designOk: true }, designReview: { terbaca: true, brand: true, konsisten: true } });
    review('QA'); s = await orch.once(); expect(s.jobs[0].phase).toBe('awaiting_owner'); expect(await planStatus()).toBe('menunggu');
  }, 180_000);

  it('revisi dari owner membuat ulang tahap dengan catatan owner; keputusan approve membuat job approved', async () => {
    const gate = await import('../scripts/megaclass/owner-gate.mjs'); const store = await import('../scripts/megaclass/plan-store.mjs');
    expect(gate.recordDecision({ id: 'MC-001', decision: 'revise', to: 'designer', note: 'judul slide 1 terlalu panjang' }).ok).toBe(true);
    let s = await orch.once(); const d = fp.last('Designer'); expect(d.description).toMatch(/Revisi dari OWNER/); expect(d.description).toMatch(/judul slide 1 terlalu panjang/);
    expect(s.jobs[0].phase).toBe('running'); expect(s.jobs[0].qaLoops).toBe(0); expect(store.readPlan()[0].status).toBe('produksi');
    // kembali ke menunggu secara manual (QA ulang tidak diulang di sini) lalu approve → approved
    s.jobs[0].phase = 'awaiting_owner'; s.jobs[0].awaitedMs = Date.now(); orch.writeState(s); store.setPlanStatus('MC-001', 'menunggu');
    await orch.once(); expect((await orch.readState()).jobs[0].phase).toBe('awaiting_owner'); // revisi lama tidak diproses ulang
    gate.recordDecision({ id: 'MC-001', decision: 'reject', note: 'batal' }); await orch.once(); expect((await orch.readState()).jobs[0].phase).toBe('done');
  }, 60_000);

  it('keluaran tidak valid ditolak kode dan diulang dengan alasan', async () => {
    const store = await import('../scripts/megaclass/plan-store.mjs');
    const items = store.readPlan(); items.push({ ...plan, id: 'MC-002', status: undefined }); delete items[1].status; expect(store.savePlan(items).saved).toBe(true);
    const f = orch.filesFor('MC-002');
    let s = await orch.once(); const job = s.jobs.find((x) => x.id === 'MC-002'); expect(job.phase).toBe('running');
    put(f.brief, { ...brief, id: 'MC-002', cta: 'web' }); fp.last('Scriptwriter').status = 'in_review';
    s = await orch.once(); const again = fp.last('Scriptwriter'); expect(again.description).toMatch(/ditolak kode/); expect(again.description).toMatch(/CTA brief/);
    expect(existsSync(path.join(f.dir, 'arsip'))).toBe(true);
  }, 60_000);
});

describe('perencanaan oleh Manager', () => {
  it('Manager diminta → draf sah diterima KODE → rencana bertambah; draf buruk ditolak dengan umpan balik', async () => {
    const store = await import('../scripts/megaclass/plan-store.mjs');
    const planning = await import('../scripts/megaclass/planning.mjs');
    // antrean "rencana" habis → Manager diminta
    const items = store.readPlan().map((i) => ({ ...i, status: 'tayang' })); expect(store.savePlan(items).saved).toBe(true);
    const now = Date.now(); const week = planning.needsPlanning(items, new Date(now)).week;
    let s = await orch.once(); expect(s.planning.phase).toBe('running'); const mgr = fp.last('Rencana konten'); expect(mgr.description).toMatch(/=== DATA/); expect(mgr.description).toMatch(new RegExp(`minggu ${week}`));
    const ids = planning.nextIds(items, 4);
    process.env.MEGA_SKIP_URL_CHECK = '1'; // URL contoh tidak dibuka lewat jaringan
    const mk = (id, funnel, cta, style) => ({ id, week, platforms: ['tiktok'], funnel, segment: 'umum', angle: 'sudut-uji-' + id.toLowerCase(), format: 'video-faceless', talent: 'cewek', style, cta, sistem: 'landing page', masalahAudiens: 'lead tidak ditindaklanjuti', tren: 'belum diriset', sumber: [{ judul: 'Berita uji nomor ' + id, url: 'https://berita.example/' + id, terbit: new Date(Date.now() - 6 * 3600_000).toISOString() }], hypothesis: plan.hypothesis });
    // draf buruk: sumber basi (BOFU tanpa sumber kini dipromosikan otomatis oleh kode, jadi 'tanpa BOFU' bukan lagi alasan penolakan)
    const basi = { judul: 'Berita basi', url: 'https://berita.example/basi', terbit: new Date(Date.now() - 400 * 3600_000).toISOString() };
    writeFileSync(orch.DRAFT_FILE, JSON.stringify({ items: [{ ...mk(ids[0], 'tofu', 'follow', 'edukasi'), sumber: [basi] }, mk(ids[1], 'tofu', 'follow', 'edukasi'), mk(ids[2], 'mofu', 'simpan', 'bukti'), mk(ids[3], 'mofu', 'simpan', 'bukti')].slice(0, 2) }));
    mgr.status = 'in_review'; s = await orch.once();
    const again = fp.last('Rencana konten'); expect(again.id).not.toBe(mgr.id); expect(again.description).toMatch(/jam lalu|batas/); expect(store.readPlan().filter((i) => i.status === 'rencana')).toHaveLength(0);
    // draf sah
    writeFileSync(orch.DRAFT_FILE, JSON.stringify({ notes: 'belum cukup data', items: [mk(ids[0], 'tofu', 'follow', 'edukasi'), mk(ids[1], 'tofu', 'follow', 'edukasi'), mk(ids[2], 'mofu', 'simpan', 'bukti'), mk(ids[3], 'bofu', 'wa', 'lead')].filter((_, i) => i === 0 || i === 3) }));
    again.status = 'in_review'; s = await orch.once();
    const queued = store.readPlan().filter((i) => i.status === 'rencana'); expect(queued.length).toBeGreaterThanOrEqual(1); expect(s.planning.phase).toBe('idle');
    expect(existsSync(orch.NOTES_FILE)).toBe(true);
  }, 60_000);
});

describe('R-TREN: verifikasi sumber tren oleh kode', () => {
  const brief = (u) => ({ tren: { rujukan: 'x'.repeat(30), sumber: u, tanggal: '2026-11-14' } });
  it('404 ditolak, beranda-redirect ditolak, halaman nyata lolos', async () => {
    const { verifyTrenSource } = await import('../scripts/megaclass/orchestrator.mjs');
    expect(await verifyTrenSource(brief('https://a.com/x/y'), async () => ({ ok: true, httpStatus: 404, finalUrl: 'https://a.com/x/y' }))).toMatch(/tidak bisa dibuka/);
    expect(await verifyTrenSource(brief('https://www.tiktok.com/discover/x'), async () => ({ ok: true, httpStatus: 200, finalUrl: 'https://www.tiktok.com/' }))).toMatch(/beranda/);
    expect(await verifyTrenSource(brief('https://a.com/blog/trends'), async () => ({ ok: true, httpStatus: 200, finalUrl: 'https://a.com/blog/trends' }))).toBeNull();
    expect(await verifyTrenSource(brief('https://a.com/blog'), async () => ({ ok: false, error: 'timeout' }))).toMatch(/timeout/);
    // 403 = server nyata yang menolak bot (mis. Forbes): diterima untuk tren.sumber; 404 tetap ditolak
    expect(await verifyTrenSource(brief('https://www.forbes.com/sites/x/2024/06/14/y/'), async () => ({ ok: false, httpStatus: 403, finalUrl: 'https://www.forbes.com/sites/x/2024/06/14/y/' }))).toBeNull();
    expect(await verifyTrenSource(brief('https://a.com/x'), async () => ({ ok: false, httpStatus: 404 }))).toMatch(/tidak bisa dibuka/);
  });
  it('cek isi sound (mustContain) tidak dilonggarkan oleh 403', async () => {
    const { verifyPageUrl } = await import('../scripts/megaclass/orchestrator.mjs');
    expect(await verifyPageUrl('https://a.com/s', async () => ({ ok: false, httpStatus: 403 }), 'Paranoid')).toMatch(/tidak bisa dibuka/);
  });
  it('normalizeFacelessBrief: potong narasi >80 dan jepit broll.after, hanya video-faceless', async () => {
    const { normalizeFacelessBrief } = await import('../scripts/megaclass/checks.mjs');
    const long = 'Kalimat pertama yang cukup panjang untuk uji, lalu kalimat kedua yang membuat total melebihi batas delapan puluh karakter.';
    const b = { video: { scenes: [{ narration: long, studio: { broll: { kind: 'kartu', after: 12 } } }, { narration: 'pendek' }] } };
    const r = normalizeFacelessBrief(b, { format: 'video-faceless' });
    expect(r.brief.video.scenes[0].narration.length).toBeLessThanOrEqual(80);
    expect(r.brief.video.scenes[0].narration.length).toBeGreaterThan(29);
    expect(r.brief.video.scenes[0].studio.broll.after).toBe(8);
    expect(r.brief.video.scenes[1].narration).toBe('pendek');
    expect(b.video.scenes[0].narration).toBe(long);
    expect(r.changes.length).toBe(2);
    expect(normalizeFacelessBrief(b, { format: 'carousel' }).changes).toEqual([]);
  });
});

describe('R-SOUND-TREN: sumber rekomendasi sound diverifikasi kode', () => {
  it('sumber 404 ditolak, halaman nyata lolos', async () => {
    const { verifySoundTren } = await import('../scripts/megaclass/orchestrator.mjs');
    const sb = (u) => ({ soundTren: [{ title: 'Lo-fi Beat', sumber: u }] });
    expect((await verifySoundTren(sb('https://a.com/x'), async () => ({ ok: true, httpStatus: 404, finalUrl: 'https://a.com/x' })))[0]).toMatch(/soundTren\[0\]\.sumber: tidak bisa dibuka/);
    expect(await verifySoundTren({ soundTren: [{ title: 'Lo-fi Beat', sumber: 'https://a.com/trend' }] }, async () => ({ ok: true, httpStatus: 200, finalUrl: 'https://a.com/trend', html: '<p>Top sounds: Lo-Fi Beat, others</p>' }))).toBeNull();
    expect((await verifySoundTren({ soundTren: [{ title: 'Lo-fi Beat', sumber: 'https://www.tiktok.com/music/x-1' }] }, async () => ({ ok: true, httpStatus: 200, finalUrl: 'https://www.tiktok.com/music/x-1', html: '<html>shell</html>' })))[0]).toMatch(/tidak memuat/);
    expect(await verifySoundTren({}, async () => ({ ok: true }))).toBeNull();
  });
});


describe('pruneSoundTren: saran, tidak pernah menolak', () => {
  it('membuang butir yang 403/tak memuat judul tetapi mempertahankan yang valid', async () => {
    const { pruneSoundTren } = await import('../scripts/megaclass/orchestrator.mjs');
    const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const path = await import('node:path');
    const f = path.join(mkdtempSync(path.join(tmpdir(), 'sound-')), 'brief.json'); const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const brief = { id: 'x', soundTren: [{ title: 'Lagu A', why: 'w', sumber: 'https://bagus.com/a', tanggal: day }, { title: 'Lagu B', why: 'w', sumber: 'https://tokchart.com/b', tanggal: day }] };
    const check = async (u) => (u.includes('tokchart') ? { ok: false, httpStatus: 403, finalUrl: u } : { ok: true, httpStatus: 200, finalUrl: u, html: '<p>Lagu A</p>' });
    writeFileSync(f, JSON.stringify(brief)); const n = await pruneSoundTren(f, brief, check);
    expect(n).toBe(1); expect(JSON.parse(readFileSync(f, 'utf8')).soundTren.map((x) => x.title)).toEqual(['Lagu A']);
    const brief2 = { id: 'y', soundTren: [{ title: 'Lagu B', why: 'w', sumber: 'https://tokchart.com/b', tanggal: day }] }; writeFileSync(f, JSON.stringify(brief2));
    expect(await pruneSoundTren(f, brief2, check)).toBe(1); expect(JSON.parse(readFileSync(f, 'utf8')).soundTren).toBeUndefined();
  });
});
