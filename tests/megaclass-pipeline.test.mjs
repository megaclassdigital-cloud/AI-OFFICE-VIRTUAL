import { describe, it, expect } from 'vitest';
import { checkBrief, checkDesign, checkMegaQa, forbiddenIn, contrast, loadTemplates } from '../scripts/megaclass/checks.mjs';
import { newJob, step, pickNext, stageDescription, LIMITS, STAGES } from '../scripts/megaclass/pipeline-core.mjs';

const plan = (o = {}) => ({ id: 'MC-001', week: '2026-W46', platforms: ['tiktok'], funnel: 'bofu', segment: 'umum', angle: 'biaya-sebenarnya', format: 'video-faceless', style: 'lead', cta: 'wa', hypothesis: 'Kami yakin cerita biaya website sebenarnya menghasilkan lead lebih banyak karena harga tersembunyi ditakuti.', ...o });
const ADEGAN = { set: 'kantor', konteks: 'Staf kantor melihat biaya website membengkak di layar.', aktor: [{ id: 'budi', peran: 'pria', posisi: 'tengah', aksi: [{ a: 'berpikir' }] }] };
const TREN = () => ({ rujukan: 'Hook angka mengejutkan lalu penjelasan cepat, format yang sedang naik di Reels', sumber: 'https://www.bps.go.id/id', tanggal: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10) }); // tren segar (maks 45 hari)
const brief = (o = {}) => ({
  tren: TREN(), id: 'MC-001', hook: 'Biaya website sebenarnya jarang dibahas di awal', story: ['Banyak pemilik usaha kaget dengan biaya tambahan website.', 'Biaya domain, hosting, dan revisi sering tidak dijelaskan.', 'Kami jelaskan semuanya di awal supaya tidak ada kejutan.'],
  proof: { source: 'studi-kasus', ref: 'PT Baja Indah Mandiri' }, cta: 'wa',
  video: { scenes: [{ narration: 'Biaya website bukan cuma desain', visual: 'teks besar biaya website', seconds: 8, adegan: ADEGAN }, { narration: 'Ada domain, hosting, dan revisi', visual: 'tiga ikon', seconds: 10, adegan: ADEGAN }, { narration: 'Follow, like, dan komen: biaya mana yang paling mengejutkan?', visual: 'teks ajakan', seconds: 10, adegan: ADEGAN }] },
  design: { headline: 'Biaya website sebenarnya', points: ['Domain', 'Hosting', 'Revisi'], caption: 'Rincian biaya website jelas di awal.' }, ...o,
});
const slide = (template, slots, extra = {}) => ({ template, slots, ...extra });
const design = (o = {}) => ({
  id: 'MC-001', format: 'video-faceless', colorVariant: 'gelap', slides: [
    slide('hook', { title: 'Biaya website sebenarnya jarang dibahas' }, { seconds: 8 }),
    slide('list', { title: 'Biaya website bukan cuma desain', items: ['Domain', 'Hosting', 'Revisi'] }, { seconds: 10, icon: 'checklist', emphasis: ['Biaya'] }),
    slide('cta', { title: 'Tanya kami untuk rincian jelas' }, { seconds: 8 }),
  ], ...o,
});

describe('checkBrief', () => {
  it('brief sehat lolos', () => { const r = checkBrief(brief(), plan()); expect(r.errors).toEqual([]); expect(r.ok).toBe(true); });
  it('CTA berbeda dari rencana ditolak', () => { expect(checkBrief(brief({ cta: 'web' }), plan()).errors.join()).toMatch(/CTA brief/); });
  it('studi kasus karangan ditolak', () => { expect(checkBrief(brief({ proof: { source: 'studi-kasus', ref: 'PT Maju Jaya' } }), plan()).ok).toBe(false); });
  it('fiktif wajib disebut fiktif', () => { expect(checkBrief(brief({ proof: { source: 'fiktif-ditandai', ref: 'contoh' } }), plan()).errors.join()).toMatch(/fiktif/); });
  it('nomor telepon, URL, keyword CTA, janji berlebihan ditolak', () => {
    expect(forbiddenIn('hubungi 0898-7633-469')).toHaveLength(1);
    expect(forbiddenIn('buka https://megaclassdigital.com')).toHaveLength(1);
    expect(forbiddenIn('komen kata WEBSITE ya')).toHaveLength(1);
    expect(forbiddenIn('hasil pasti naik')).toHaveLength(1);
    expect(forbiddenIn('ceritakan kebutuhan bisnis Anda')).toEqual([]);
  });
  it('bukti tidak ada pada BOFU: peringatan, bukan galat', () => { const r = checkBrief(brief({ proof: { source: 'tidak-ada', needsFromOwner: 'testimoni' } }), plan()); expect(r.ok).toBe(true); expect(r.warnings.join()).toMatch(/BOFU tanpa bukti/); });
});

describe('checkDesign', () => {
  const tpl = loadTemplates();
  it('desain sehat lolos', () => { const r = checkDesign(design(), brief(), plan(), tpl); expect(r.errors).toEqual([]); });
  it('semua colorVariant memenuhi kontras', () => { for (const k of Object.keys(tpl.colorVariants)) expect(checkDesign(design({ colorVariant: k }), brief(), plan(), tpl).errors.filter((e) => /kontras/.test(e))).toEqual([]); expect(contrast('#ffffff', '#020617')).toBeGreaterThan(15); });
  it('slot melebihi batas ditolak, tidak dipotong', () => { const d = design(); d.slides[0].slots.title = 'x'.repeat(95); expect(checkDesign(d, brief(), plan(), tpl).errors.join()).toMatch(/> 90 karakter/); });
  it('template/ikon/slot asing, emphasis tak ada, durasi, slide pertama/terakhir', () => {
    const d = design(); d.slides[1].icon = 'naga'; d.slides[1].emphasis = ['ZZZ']; d.slides[0].seconds = 1;
    const e = checkDesign(d, brief(), plan(), tpl).errors.join();
    expect(e).toMatch(/ikon "naga"/); expect(e).toMatch(/penekanan "ZZZ"/); expect(e).toMatch(/seconds 1/);
    const d2 = design(); d2.slides.pop(); expect(checkDesign(d2, brief(), plan(), tpl).errors.join()).toMatch(/slide terakhir harus template "cta"/);
    const d3 = design(); d3.slides[0].template = 'statement'; expect(checkDesign(d3, brief(), plan(), tpl).errors.join()).toMatch(/pertama harus template "hook"/);
  });
  it('format harus sama dengan rencana; video wajib seconds; total 20-60', () => {
    expect(checkDesign(design({ format: 'carousel' }), brief(), plan(), tpl).errors.join()).toMatch(/format desain/);
    const d = design(); d.slides.forEach((s) => { s.seconds = 3; }); expect(checkDesign(d, brief(), plan(), tpl).errors.join()).toMatch(/durasi video 9 dtk/);
  });
  it('nomor telepon di slide ditolak', () => { const d = design(); d.slides[2].slots.body = 'WA 0898-7633-469'; expect(checkDesign(d, brief(), plan(), tpl).errors.join()).toMatch(/nomor telepon/); });
});

describe('checkMegaQa', () => {
  const ok = { passed: true, notes: [], llmReview: { textOk: true, designOk: true }, designReview: { terbaca: true, brand: true, konsisten: true } };
  it('lolos hanya dengan penilaian eksplisit', () => { expect(checkMegaQa(ok).ok).toBe(true); expect(checkMegaQa({ passed: true }).ok).toBe(false); expect(checkMegaQa({ ...ok, designReview: { terbaca: true, brand: false, konsisten: true } }).ok).toBe(false); });
  it('menolak dengan returnTo atau disimpulkan; tanpa petunjuk = fatal', () => {
    expect(checkMegaQa({ passed: false, notes: ['x'], returnTo: ['designer'] }).qaReturn.to).toBe('designer');
    expect(checkMegaQa({ passed: false, notes: ['x'], llmReview: { textOk: false, designOk: true } }).qaReturn.to).toBe('scriptwriter');
    expect(checkMegaQa({ passed: false, notes: ['x'] }).fatal).toBe(true);
  });
});

describe('pipeline-core', () => {
  const T = 1_000_000;
  const run = (job, facts) => step(job, { nowMs: T, ...facts });
  it('tahap berjalan tanpa issue lebih dari 3 menit dibuat ulang (tidak macet selamanya)', () => {
    const job = { ...newJob({ id: 'MC-001', nowMs: T - 10 * 60_000 }), phase: 'running', stageIndex: 0, stageIssueId: null, stageStartedMs: T - 10 * 60_000 };
    expect(step(job, { nowMs: T, stage: null }).actions).toEqual([{ type: 'createStage', stage: 'scriptwriter', feedback: null }]);
    expect(step({ ...job, stageStartedMs: T - 30_000 }, { nowMs: T, stage: null }).actions).toEqual([]);
  });
  it('queued → buat tahap scriptwriter', () => { const { job, actions } = run(newJob({ id: 'MC-001', nowMs: T }), {}); expect(job.phase).toBe('running'); expect(actions).toEqual([{ type: 'createStage', stage: 'scriptwriter', feedback: null }]); });
  const running = (stage) => ({ ...newJob({ id: 'MC-001', nowMs: T }), phase: 'running', stageIndex: STAGES.indexOf(stage), stageIssueId: 'i1', stageStartedMs: T });
  it('scriptwriter ok → designer; designer ok → render; render ok → qa; qa ok → menunggu owner', () => {
    let r = run(running('scriptwriter'), { stage: { status: 'in_review' }, output: { ok: true } }); expect(r.actions[0]).toMatchObject({ type: 'createStage', stage: 'designer' });
    r = run(running('designer'), { stage: { status: 'in_review' }, output: { ok: true } }); expect(r.job.phase).toBe('rendering'); expect(r.actions[0].type).toBe('render');
    r = run(r.job, { render: { ok: true } }); expect(r.actions.at(-1)).toMatchObject({ type: 'createStage', stage: 'qa' });
    r = run(running('qa'), { stage: { status: 'in_review' }, output: { ok: true } }); expect(r.job.phase).toBe('awaiting_owner'); expect(r.actions[0].type).toBe('awaitOwner');
  });
  it('render gagal kembali ke designer; setelah batas putaran = blokir', () => {
    let r = run({ ...running('designer'), phase: 'rendering' }, { render: { ok: false, errors: ['teks terpotong'] } }); expect(r.actions[0]).toMatchObject({ stage: 'designer' }); expect(r.job.qaLoops).toBe(1);
    r = run({ ...running('designer'), phase: 'rendering', qaLoops: LIMITS.maxQaLoops }, { render: { ok: false, errors: ['x'] } }); expect(r.job.phase).toBe('blocked');
  });
  it('QA menolak → kembali ke departemen; putaran habis → ke owner dengan catatan', () => {
    const q = { stage: { status: 'in_review' }, output: { ok: false, qaReturn: { to: 'designer', notes: ['slide 2 kontras rendah'] } } };
    let r = run(running('qa'), q); expect(r.actions[0]).toMatchObject({ stage: 'designer' }); expect(r.actions[0].feedback).toMatch(/slide 2 kontras/); expect(r.job.qaLoops).toBe(1);
    r = run({ ...running('qa'), qaLoops: LIMITS.maxQaLoops }, q); expect(r.job.phase).toBe('awaiting_owner'); expect(r.job.remaining).toEqual(['slide 2 kontras rendah']);
  });
  it('keluaran tidak valid: ulang dua kali lalu blokir; vonis fatal = blokir', () => {
    const bad = { stage: { status: 'in_review' }, output: { ok: false, errors: ['id salah'] } };
    let r = run(running('scriptwriter'), bad); expect(r.actions[0].type).toBe('retryStage');
    r = run({ ...running('scriptwriter'), invalid: LIMITS.maxInvalidOutputs }, bad); expect(r.job.phase).toBe('blocked');
    r = run(running('qa'), { stage: { status: 'blocked' }, output: { ok: false, fatal: true, errors: ['QA menolak'] } }); expect(r.job.phase).toBe('blocked');
  });
  it('agent gagal: ulang sampai batas lalu blokir; batas waktu = blokir', () => {
    let r = run(running('designer'), { stage: { status: 'in_progress', failed: true, error: 'rate limit 429' } }); expect(r.job.pendingRetry).toBeTruthy(); /* batas pemakaian: tahan menunggu failover model, bukan ulang langsung */
    r = run({ ...running('designer'), attempts: LIMITS.maxStageAttempts - 1 }, { stage: { status: 'in_progress', failed: true, error: 'x' } }); expect(r.job.phase).toBe('blocked');
    r = step(running('designer'), { nowMs: T + LIMITS.stageTimeoutMs + 1, stage: { status: 'in_progress' } }); expect(r.job.phase).toBe('blocked');
  });
  it('pickNext menghormati batas aktif, status rencana, dan urutan', () => {
    const items = [plan({ id: 'MC-003' }), plan({ id: 'MC-001' }), plan({ id: 'MC-002', status: 'tayang' })];
    expect(pickNext(items, []).map((x) => x.id)).toEqual(['MC-001', 'MC-003']);
    expect(pickNext(items, [{ id: 'MC-001', phase: 'running' }]).map((x) => x.id)).toEqual(['MC-003']);
    expect(pickNext(items, [{ id: 'A', phase: 'running' }, { id: 'B', phase: 'queued' }])).toEqual([]);
  });
  it('stageDescription memuat identitas, aturan tahap, dan umpan balik', () => {
    const d = stageDescription({ stage: 'designer', item: plan(), files: { brief: 'b.json', output: 'd.json', templates: 't.json' }, feedback: 'perbaiki slide 2' });
    expect(d).toMatch(/MC-001/); expect(d).toMatch(/slide terakhir "cta"/); expect(d).toMatch(/perbaiki slide 2/);
  });
});

describe('checkBrief: Scriptwriter menyutradarai video faceless', () => {
  it('video faceless tanpa arahan adegan ditolak', () => {
    const b = brief(); b.video.scenes.forEach((x) => delete x.adegan);
    const r = checkBrief(b, plan()); expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/adegan wajib/);
  });
  it('format non-video (desain/carousel) tidak diwajibkan adegan', () => {
    const b = brief(); b.video.scenes.forEach((x) => delete x.adegan);
    const r = checkBrief(b, plan({ format: 'carousel' })); expect(r.errors.join()).not.toMatch(/adegan wajib/);
  });
  it('id aktor ganda ditolak', () => {
    const b = brief(); b.video.scenes[0].adegan = { ...ADEGAN, aktor: [{ id: 'budi', peran: 'pria', posisi: 'kiri', aksi: [{ a: 'diam' }] }, { id: 'budi', peran: 'wanita', posisi: 'kanan', aksi: [{ a: 'diam' }] }] };
    expect(checkBrief(b, plan()).errors.join()).toMatch(/id ganda/);
  });
});

describe('checkBrief: konsep marketing agresif', () => {
  it('edukasi wajib kalimat khas "Inilah pentingnya" dan fokusSistem', () => {
    const r = checkBrief(brief(), plan({ style: 'edukasi' })); expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/fokusSistem/); expect(r.errors.join()).toMatch(/Inilah pentingnya/);
  });
  it('edukasi lengkap lolos', () => {
    const b = brief({ fokusSistem: 'landing page', hook: 'Inilah pentingnya landing page: calon pembeli tidak tersasar lagi' });
    const r = checkBrief(b, plan({ style: 'edukasi' })); expect(r.errors).toEqual([]); expect(r.ok).toBe(true);
  });
  it('CTA agresif: adegan terakhir wajib follow, like, komen, dan pertanyaan', () => {
    const b = brief(); b.video.scenes.at(-1).narration = 'Terima kasih sudah menonton video ini sampai habis';
    const r = checkBrief(b, plan()); expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/follow/); expect(r.errors.join()).toMatch(/like/); expect(r.errors.join()).toMatch(/komen/); expect(r.errors.join()).toMatch(/PERTANYAAN/);
  });
  it('komen berupa keyword tetap dilarang (O-011)', () => {
    const b = brief(); b.video.scenes.at(-1).narration = 'Follow, like, dan komen KATA website untuk dapat link, setuju?';
    expect(checkBrief(b, plan()).ok).toBe(false);
  });
});
describe('gerbang tren video (R-TREN)', () => {
  it('video tanpa tren ditolak; tren basi/palsu ditolak; tren segar lolos', () => {
    const p = plan(); const b = brief(); delete b.tren;
    expect(checkBrief(b, p).errors.join(' ')).toMatch(/brief.tren/);
    expect(checkBrief(brief({ tren: { ...TREN(), tanggal: '2026-01-01' } }), p).errors.join(' ')).toMatch(/maks 45/);
    expect(checkBrief(brief({ tren: { ...TREN(), sumber: 'https://example.com/x' } }), p).errors.join(' ')).toMatch(/tren.sumber/);
    expect(checkBrief(brief(), p).errors).toEqual([]);
  });
});

describe('pembenahan macet 25 Nov 2026 (limit model & tahap tanpa keluaran)', () => {
  const NOW = 1_800_000_000_000;
  const running = (o = {}) => ({ ...newJob({ id: 'MC-901', nowMs: NOW - 5 * 3600_000 }), phase: 'running', stageIndex: 0, stageIssueId: 'iss-1', stageStartedMs: NOW - 5 * 3600_000, ...o });
  it('galat sisi penyedia (Unexpected server error / high demand) = tunggu model cadangan, bukan menghabiskan percobaan', () => {
    for (const error of ['Unexpected server error. Check server logs for details.', 'This model is currently experiencing high demand. Spikes in demand are usually temporary.', 'Requests ending with a model turn are not supported']) {
      const r = step(running({ stageStartedMs: NOW - 60_000 }), { nowMs: NOW, stage: { status: 'blocked', failed: true, error }, output: null });
      expect(r.job.phase).toBe('running'); expect(r.job.attempts).toBe(0); expect(r.job.limitHits).toBe(1); expect(r.job.pendingRetry).toBeTruthy();
    }
  });
  it('issue tahap sudah done tetapi tanpa keluaran sampai batas waktu: diulang, bukan menunggu selamanya (MC-019)', () => {
    const r = step(running(), { nowMs: NOW, stage: { status: 'done', failed: false }, output: null });
    expect(r.job.phase).toBe('running'); expect(r.job.attempts).toBe(1); expect(r.actions[0]).toMatchObject({ type: 'retryStage', stage: 'scriptwriter' });
    expect(r.job.stageIssueId).toBeNull();
  });
  it('menutup tahap tanpa keluaran berulang kali akhirnya diblokir dengan alasan jelas', () => {
    const r = step(running({ attempts: LIMITS.maxStageAttempts - 1 }), { nowMs: NOW, stage: { status: 'done', failed: false }, output: null });
    expect(r.job.phase).toBe('blocked'); expect(r.job.blockReason).toMatch(/tanpa menulis keluaran/);
  });
  it('tahap done yang baru berjalan sebentar tidak diulang (masih ada waktu menilai keluaran)', () => {
    const r = step(running({ stageStartedMs: NOW - 5 * 60_000 }), { nowMs: NOW, stage: { status: 'done', failed: false }, output: null });
    expect(r.actions).toEqual([]); expect(r.job.phase).toBe('running');
  });
});
