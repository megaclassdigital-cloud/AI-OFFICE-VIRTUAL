// Format talent-studio (13 Nov 2026): aturan satu talent per video, shot/kartu, draf mekanis, pemeriksa storyboard, halaman HyperFrames deterministik.
import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ensureFootage, footageRequests } from '../scripts/megaclass/footage.mjs';
import { checkBrief } from '../scripts/megaclass/checks.mjs';
import { draftStoryboard } from '../scripts/megaclass/storyboard-draft.mjs';
import { checkStoryboard } from '../scripts/megaclass/storyboard-checks.mjs';
import { checkTalentDirection } from '../scripts/megaclass/talent-rules.mjs';
import { buildTalentPage, planSegments, autoSfx, talentSvg, talentTiming, validateTalentDesign, designFile, talentHasDesign } from '../scripts/megaclass/talent-studio.mjs';
import { stageDescription } from '../scripts/megaclass/pipeline-core.mjs';
import { validatePlan } from '../scripts/megaclass/plan-core.mjs';

const TREN = () => ({ rujukan: 'Hook angka mengejutkan lalu penjelasan cepat, format yang sedang naik di Reels', sumber: 'https://www.bps.go.id/id', tanggal: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10) }); // tren segar (maks 45 hari)
const brief = () => ({ ...JSON.parse(readFileSync(new URL('../fixtures/megaclass/brief-talent.json', import.meta.url), 'utf8')), tren: TREN(), soundTren: [{ title: 'Sound tren uji', artist: 'Artis Uji', why: 'sedang naik minggu ini', sumber: 'https://www.bps.go.id/id', tanggal: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10) }] });
const plan = { id: 'MC-001', format: 'video-faceless', cta: 'follow', funnel: 'tofu', style: 'challenge', talent: 'cowok' };
const SOUND = () => ({ recommendations: [{ title: 'Sound tren uji', artist: 'Artis Uji', platform: 'tiktok', why: 'sedang naik minggu ini', source: 'https://www.bps.go.id/id', checkedAt: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10) }] });
const sb0 = () => draftStoryboard(brief()).storyboard;

describe('talent-studio: brief', () => {
  it('fixture lolos', () => { expect(checkBrief(brief(), plan).errors).toEqual([]); });
  it('talent harus sama dengan rencana', () => { const b = brief(); b.video.talent = 'cewek'; expect(checkBrief(b, plan).errors.join('|')).toMatch(/harus sama dengan rencana/); });
  it('talent tidak dikenal ditolak skema', () => { const b = brief(); b.video.talent = 'dua'; expect(checkBrief(b, plan).ok).toBe(false); });
  it('shot sama berturut-turut ditolak', () => { const b = brief(); b.video.scenes[1].studio.shot = 'cu'; expect(checkBrief(b, plan).errors.join('|')).toMatch(/shot sama dengan adegan sebelumnya/); });
  it('kartu kurang ditolak', () => { const b = brief(); for (const i of [0, 1, 2, 4]) delete b.video.scenes[i].studio.broll; expect(checkBrief(b, plan).errors.join('|')).toMatch(/kartu B-roll kurang/); });
  it('angka kartu yang tidak diucapkan ditolak', () => { const b = brief(); b.video.scenes[1].studio.broll.value = '97'; expect(checkBrief(b, plan).errors.join('|')).toMatch(/angka "97"/); });
  it('keyword CTA di kartu ditolak', () => { const b = brief(); b.video.scenes[6].studio.broll.title = 'Komen kata HOOK sekarang'; expect(checkBrief(b, plan).errors.join('|')).toMatch(/keyword CTA/); });
  it('mark harus ada di title', () => { const e = checkTalentDirection({ talent: 'cowok', scenes: [{ narration: 'satu dua tiga empat', shot: 'cu', broll: { kind: 'kartu', title: 'Halo', mark: 'xyz', after: 2 } }] }); expect(e.join('|')).toMatch(/mark/); });
});

describe('talent-studio: draf dan pemeriksa storyboard', () => {
  it('draf mekanis lolos pemeriksa', () => { const b = brief(); const d = draftStoryboard(b); expect(d.errors).toEqual([]); expect(d.storyboard.scenes.every((s) => s.type === 'talent' && s.data.talent === 'cowok')).toBe(true); expect(d.storyboard.sound.recommendations[0].source).toBe('https://www.bps.go.id/id'); expect(checkStoryboard(d.storyboard, b, plan).errors).toEqual([]); const nb = { ...b }; delete nb.soundTren; expect(checkStoryboard(draftStoryboard(nb).storyboard, nb, plan).errors.join('|')).not.toMatch(/sound.recommendations/); expect(checkBrief(nb, plan).errors.join('|')).not.toMatch(/soundTren/); });
  it('dua talent dalam satu video ditolak', () => { const sb = sb0(); sb.scenes[2].data.talent = 'cewek'; expect(checkStoryboard(sb, brief(), plan).errors.join('|')).toMatch(/satu video = satu talent/); });
  it('caption harus sama dengan narasi', () => { const sb = sb0(); sb.scenes[0].caption = 'Kalimat lain saja'; expect(checkStoryboard(sb, brief(), plan).errors.join('|')).toMatch(/caption harus sama persis/); });
  it('editor tidak boleh menghapus kartu', () => { const sb = sb0(); delete sb.scenes[0].data.broll; expect(checkStoryboard(sb, brief(), plan).errors.join('|')).toMatch(/kartu B-roll/); });
  it('tipe campuran ditolak', () => { const sb = sb0(); sb.scenes[3] = { type: 'hook', seconds: 4, caption: sb.scenes[3].caption, data: { title: 'Judul' } }; expect(checkStoryboard(sb, brief(), plan).ok).toBe(false); });
});

describe('talent-studio: render', () => {
  it('dua talent berbeda tetapi sama-sama bermerek', () => {
    const a = talentSvg('cowok'); const c = talentSvg('cewek'); expect(a).not.toEqual(c);
    for (const s of [a, c]) { for (const id of ['hostg', 'headg', 'browL', 'eyeR', 'mouth']) expect(s).toContain(`id="${id}"`); expect(s).toContain('MC'); expect(s).toContain('#1d4ed8'); }
    expect(() => talentSvg('robot')).toThrow();
  });
  it('potongan: A-roll dulu, kartu minimal 1,4 dtk', () => {
    const s = sb0(); const segs = planSegments(s, talentTiming(s, null));
    expect(segs[0].ty).toBe('A');
    const bs = segs.filter((x) => x.ty === 'B'); expect(bs).toHaveLength(s.scenes.filter((x) => x.data.broll).length);
    for (const g of bs) expect(g.te - g.ts).toBeGreaterThanOrEqual(1.39);
  });
  it('sfx otomatis: whoosh ke kartu, maks 4, hanya nama sah', () => {
    const s = sb0(); const t = talentTiming(s, null); const fx = autoSfx(s, t, planSegments(s, t));
    expect(fx.every((a) => a.length <= 4 && a.every((e) => ['whoosh', 'pop', 'ding'].includes(e.name)))).toBe(true);
    expect(fx[0].some((e) => e.name === 'whoosh')).toBe(true);
  });
  it('halaman deterministik dan lengkap', () => {
    const s = sb0(); const html = buildTalentPage(s, talentTiming(s, null), '/*gsap*/', { cta: { site: 'megaclassdigital.com' } });
    expect(html).toContain('data-composition-id="main"'); expect(html).toContain(`data-duration="${s.scenes.reduce((a, x) => a + x.seconds, 0)}"`);
    for (const i of [0, 1, 2, 4, 6]) expect(html).toContain(`id="b${i}"`);
    expect(html).toContain('ILUSTRASI'); expect(html).toContain('MEGA CLASS DIGITAL'); expect(html).toContain('megaclassdigital.com');
    expect(html).not.toMatch(/Math\.random|Date\.now|repeat:\s*-1|<audio/);
  });
  it('talent cewek dirender dengan rambut khasnya', () => {
    const b = brief(); b.video.talent = 'cewek'; const s = draftStoryboard(b).storyboard;
    const html = buildTalentPage(s, talentTiming(s, null), '/*g*/'); expect(html).toContain('--rambut: #2b1b17');
  });
});

describe('talent-studio: agen dan rencana', () => {
  const item = { id: 'MC-9', funnel: 'tofu', format: 'video-faceless', segment: 'a', angle: 'b', style: 'challenge', cta: 'follow', platforms: ['instagram'], hypothesis: 'x', talent: 'cewek' };
  const f = { output: 'o', brief: 'b', draft: 'd', skill2: 's', templates: 't' };
  it('instruksi memakai talent-studio, bukan sutradara 3D', () => {
    const sw = stageDescription({ stage: 'scriptwriter', item, files: f }); expect(sw).toContain('TALENT-STUDIO'); expect(sw).toContain('"cewek"'); expect(sw).not.toContain('SUTRADARA');
    expect(stageDescription({ stage: 'video-editor', item, files: f })).toContain('EKSEKUTOR format talent-studio');
    expect(stageDescription({ stage: 'qa', item, files: f })).toContain('TALENT-STUDIO');
  });
  it('butir tanpa talent tetap format lama', () => { const { talent, ...old } = item; expect(stageDescription({ stage: 'scriptwriter', item: old, files: { output: 'o' } })).toContain('SUTRADARA'); });
  it('skema rencana menolak talent aneh', () => {
    const base = { ...item, week: '2026-W46', segment: 'pemilik-umkm', angle: 'biaya-sebenarnya', status: 'rencana', funnel: 'bofu', cta: 'wa', hypothesis: 'Kami yakin X menghasilkan Y karena Z, dan ini bisa diuji.' };
    expect(validatePlan([base]).errors.join('|')).not.toMatch(/talent/);
    expect(validatePlan([{ ...base, talent: 'dua' }]).ok).toBe(false);
  });
});

// Suara (14 Nov 2026): kuota Gemini TTS per MODEL, jadi 429 berarti pindah model, bukan menunggu.
describe('rotasi model Gemini TTS', () => {
  it('daftar model unik, model utama dahulu, dan model bawaan lama yang kena kuota ada paling akhir', async () => {
    const { gemModels } = await import('../scripts/megaclass/voice.mjs');
    const m = gemModels();
    expect(new Set(m).size).toBe(m.length); expect(m.length).toBeGreaterThanOrEqual(3);
    expect(m[0]).toBe('gemini-3.1-flash-tts-preview'); expect(m.at(-1)).toBe('gemini-3.8-flash-tts');
  });
  it('video talent: badan lanjutan (#hoodext) mulai dari warna dasar SVG agar tak ada garis tegas', () => {
    const src = readFileSync(new URL('../scripts/megaclass/talent-studio.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/#hoodext\{[^}]*linear-gradient\(\$\{ts\.talents\.cowok\.hoodieGelap\}/);
  });
});

// Gerbang audio (14 Nov 2026): MC-007 (WebM bisu) dan MC-003 (-27,7 dB) sempat QA lolos sampai ke owner.
describe('gerbang audio hasil render', async () => {
  const { judgeAudio } = await import('../scripts/megaclass/video-verify.mjs');
  const ok = { file: 'MC-010-9x16.mp4', audio: true, narrated: true, meanDb: -15.2 };
  it('video bersuara dan bernarasi lolos', () => expect(judgeAudio(ok)).toEqual([]));
  it('WebM tanpa audio (kasus MC-007) ditolak', () => expect(judgeAudio({ file: 'video.webm' }).join()).toMatch(/bukan MP4/));
  it('tanpa narasi atau narasi tak terbukti ditolak', () => { expect(judgeAudio({ ...ok, narrated: false }).join()).toMatch(/narasi/); expect(judgeAudio({ ...ok, narrated: null }).join()).toMatch(/narasi/); });
  it('terlalu pelan / terlalu keras / tak terukur ditolak', () => { expect(judgeAudio({ ...ok, meanDb: -41 }).join()).toMatch(/pelan/); expect(judgeAudio({ ...ok, meanDb: -3 }).join()).toMatch(/keras/); expect(judgeAudio({ ...ok, meanDb: null }).join()).toMatch(/tidak terukur/); });
  it('tanpa objek video ditolak', () => expect(judgeAudio(null).length).toBe(1));
});

describe('talent-studio: desain karakter eksternal (14 Nov 2026)', () => {
  const raw = (g) => readFileSync(designFile(g), 'utf8').split(String.fromCharCode(13)).join('');
  it.each(['cowok', 'cewek'])('%s.svg lolos validasi struktur dan dipakai renderer', (g) => {
    expect(validateTalentDesign(raw(g))).toEqual([]);
    expect(talentHasDesign(g)).toBe(true);
    const svg = talentSvg(g);
    for (const id of ['hostg', 'headm', 'headg', 'awL', 'awR', 'armL', 'armR', 'hdL_kepal', 'hdR_terbuka', 'browL_kaget', 'smile_lebar', 'mouth_o']) expect(svg).toContain(`id="${id}"`);
    expect(svg).toContain('#1d4ed8'); // palet merek dari talent-studio.json
  });
  it('validator menolak id hilang, id ganda, raster/skrip, dan pivot yang bukan translate', () => {
    const s = raw('cowok');
    expect(validateTalentDesign(s.replace('id="hdL_kepal"', 'id="x1"')).join()).toMatch(/id hilang: hdL_kepal/);
    expect(validateTalentDesign(s.replace('id="hdR_kepal"', 'id="hdL_kepal"')).join()).toMatch(/id ganda: hdL_kepal/);
    expect(validateTalentDesign(s.replace('</svg>', '<image href="x.png"/></svg>')).join()).toMatch(/terlarang/);
    expect(validateTalentDesign(s.replace('<g id="upL">', '<g id="upL" transform="rotate(5)">')).join()).toMatch(/pivot upL/);
    expect(validateTalentDesign(s.replace('viewBox="0 0 560 520"', 'viewBox="0 0 100 100"')).join()).toMatch(/viewBox/);
  });
  it('badan diperpanjang ke bawah tanpa #hoodext, dan halaman tetap lolos', () => {
    const sb = sb0(); const page = buildTalentPage(sb, talentTiming(sb, null), '/*gsap*/');
    expect(page).not.toContain('id="hoodext"'); expect(page).toContain('"ext":true'); expect(page).toContain('#hd'); expect(page).toContain('smile_lebar');
  });
  it('MEGA_TALENT_RIG=bawaan memakai rig bawaan sebagai cadangan', () => {
    const old = process.env.MEGA_TALENT_RIG; process.env.MEGA_TALENT_RIG = 'bawaan';
    try { expect(talentHasDesign('cowok')).toBe(false); expect(talentSvg('cowok')).toContain('id="fanL"'); } finally { if (old === undefined) delete process.env.MEGA_TALENT_RIG; else process.env.MEGA_TALENT_RIG = old; }
  });
});

describe('footage nyata: tangkapan layar lewat browser (14 Nov 2026)', () => {
  const TK = { kind: 'tangkapan', objek: 'foto', query: 'tim bekerja di kantor', title: 'Tim bekerja', after: 2 };
  const withTk = (broll, i = 1) => { const b = brief(); b.video.scenes[i].studio.broll = broll; return b; };
  const tkErrors = (b) => checkBrief(b, plan).errors.filter((x) => /tangkapan/.test(x));
  it('aturan: objek wajib, halaman wajib url https, merek wajib nama, query wajib', () => {
    expect(tkErrors(withTk(TK))).toEqual([]);
    expect(tkErrors(withTk({ ...TK, objek: undefined })).join('|')).toMatch(/butuh objek/);
    expect(tkErrors(withTk({ ...TK, objek: 'halaman' })).join('|')).toMatch(/butuh url https/);
    expect(tkErrors(withTk({ ...TK, objek: 'halaman', url: 'https://www.bps.go.id/id' }))).toEqual([]);
    expect(tkErrors(withTk({ ...TK, objek: 'halaman', url: 'https://example.com/x' })).join('|')).toMatch(/butuh url https/);
    expect(tkErrors(withTk({ ...TK, objek: 'merek' })).join('|')).toMatch(/butuh nama merek/);
    expect(checkBrief(withTk({ ...TK, query: 'ab' }), plan).errors.join('|')).toMatch(/query/);
    expect(tkErrors(withTk({ ...TK, title: '' })).join('|')).toMatch(/butuh title/);
  });
  it('permintaan footage diturunkan dari storyboard', () => {
    const sb = sb0(); sb.scenes[1].data.broll = { ...TK };
    const r = footageRequests(sb); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ scene: 1, file: 'f02.png', objek: 'foto', query: 'tim bekerja di kantor' });
  });
  it('ensureFootage: ambil, pakai ulang bila permintaan sama, ambil ulang bila query berubah, berkas owner menang', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'foot-')); const sb = sb0(); sb.scenes[1].data.broll = { ...TK };
    let calls = 0; const fake = async (reqs, d) => { calls++; return reqs.map((r) => { writeFileSync(path.join(d, r.file), Buffer.alloc(4000, 1)); return { file: r.file, status: 'captured', engine: 'google', imageUrl: 'https://cdn.contoh.com/a.jpg', searchUrl: 'https://www.google.com/search' }; }); };
    const a = await ensureFootage({ storyboard: sb, dir, capture: fake }); expect(a.ok).toBe(true); expect(calls).toBe(1); expect(a.files[1].host).toBe('hasil pencarian gambar'); expect(existsSync(path.join(dir, 'footage-manifest.json'))).toBe(true);
    await ensureFootage({ storyboard: sb, dir, capture: fake }); expect(calls).toBe(1);
    sb.scenes[1].data.broll.query = 'rapat tim di ruang meeting'; await ensureFootage({ storyboard: sb, dir, capture: fake }); expect(calls).toBe(2);
    writeFileSync(path.join(dir, 'owner-f02.png'), Buffer.alloc(5000, 2)); const o = await ensureFootage({ storyboard: sb, dir, capture: fake }); expect(calls).toBe(2); expect(o.manifest.assets[0].status).toBe('owner-supplied');
  });
  it('gagal/diblokir = galat jelas (tanpa gambar pengganti) yang mengarahkan editor', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'foot-')); const sb = sb0(); sb.scenes[1].data.broll = { ...TK };
    const miss = await ensureFootage({ storyboard: sb, dir, capture: async (r) => r.map((x) => ({ file: x.file, status: 'missing', reason: 'tak ada hasil layak' })) });
    expect(miss.ok).toBe(false); expect(miss.errors.join('|')).toMatch(/FOOTAGE adegan 2: gambar tidak ditemukan.*kind 'kartu'.*SAMA/);
    const blk = await ensureFootage({ storyboard: sb, dir: mkdtempSync(path.join(tmpdir(), 'foot-')), capture: async (r) => r.map((x) => ({ file: x.file, status: 'blocked', reason: 'google: blocked' })) });
    expect(blk.errors.join('|')).toMatch(/memblokir.*CAPTCHA tidak dilewati.*owner-f02.png/);
    const boom = await ensureFootage({ storyboard: sb, dir: mkdtempSync(path.join(tmpdir(), 'foot-')), capture: async () => { throw new Error('browser mati'); } });
    expect(boom.ok).toBe(false); expect(boom.errors.join('|')).toMatch(/browser mati/);
  });
  it('kartu tangkapan dirender dengan gambar nyata dan sumbernya; tanpa footage tidak menjatuhkan halaman', () => {
    const sb = sb0(); sb.scenes[1].data.broll = { ...TK }; const dir = mkdtempSync(path.join(tmpdir(), 'foot-')); const file = path.join(dir, 'f02.png'); writeFileSync(file, Buffer.alloc(3000, 3));
    const page = buildTalentPage(sb, talentTiming(sb, null), '/*g*/', { footage: { 1: { file, host: 'bps.go.id' } } });
    expect(page).toContain('TANGKAPAN LAYAR'); expect(page).toContain('data:image/png;base64,'); expect(page).toContain('Sumber: bps.go.id'); expect(page).toContain('id="b1i"');
    expect(buildTalentPage(sb, talentTiming(sb, null), '/*g*/')).toContain('TANGKAPAN LAYAR');
  });
  it('editor boleh menurunkan tangkapan yang gagal menjadi kartu biasa (title sama), tetapi tidak jenis lain', () => {
    const b = withTk({ ...TK }); const sb = draftStoryboard(b).storyboard;
    expect(sb.scenes[1].data.broll.kind).toBe('tangkapan');
    const swapped = structuredClone(sb); swapped.scenes[1].data.broll = { kind: 'kartu', title: TK.title, after: 2 };
    expect(checkStoryboard(swapped, b, plan).errors.filter((x) => /isi kartu/.test(x))).toEqual([]);
    const other = structuredClone(sb); other.scenes[1].data.broll = { kind: 'ikon', icon: 'target', title: TK.title, after: 2 };
    expect(checkStoryboard(other, b, plan).errors.join('|')).toMatch(/isi kartu/);
  });
});

describe('R-SUARA dan R-BACKSOUND (14 Nov 2026)', () => {
  it('voiceOutliers menandai rekaman bernada menyimpang (suara perempuan di tengah video cowok)', async () => {
    const { voiceOutliers } = await import('../scripts/megaclass/voice.mjs');
    expect(voiceOutliers([105, 115, 111, 190, 117, 126, 142, 115])).toEqual([3]);
    expect(voiceOutliers([110, 115, 120, 118])).toEqual([]);
    expect(voiceOutliers([110, 190])).toEqual([]); // terlalu sedikit data
  });
  it('defaultBacksound deterministik per id, melewati trek tegang, dan bisa dimatikan', async () => {
    const { defaultBacksound } = await import('../scripts/megaclass/audio-mix.mjs');
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bed-')); const mk = (n) => { const f = path.join(d, n); fs.writeFileSync(f, 'x'); return f; };
    const pool = path.join(d, 'pool.json');
    fs.writeFileSync(pool, JSON.stringify([{ file: mk('a.mp3'), title: 'A', mood: 'ceria' }, { file: mk('b.mp3'), title: 'B', mood: 'tegang, misterius' }, { file: mk('c.mp3'), title: 'C', mood: 'cerah' }]));
    const a = defaultBacksound('MC-010', pool); expect(a.title).not.toBe('B'); expect(defaultBacksound('MC-010', pool).title).toBe(a.title);
    expect(defaultBacksound('MC-010', path.join(d, 'tidak-ada.json'))).toBeNull();
    process.env.MEGA_BACKSOUND = 'off'; try { expect(defaultBacksound('MC-010', pool)).toBeNull(); } finally { delete process.env.MEGA_BACKSOUND; }
  });
});

describe('penyaji baru: stickman dan mograf (uji format 20 Nov 2026)', () => {
  const K = ['kartu', 'daftar', 'ikon', 'pertanyaan', 'perbandingan'];
  const B = (kind, i) => kind === 'kartu' ? { kind, title: 'Judul ' + 'ab'[i % 2] } : kind === 'daftar' ? { kind, title: 'Daftar ' + 'ab'[i % 2], items: ['satu', 'dua'] } : kind === 'ikon' ? { kind, title: 'Ikon ' + 'ab'[i % 2], icon: 'uang' } : kind === 'pertanyaan' ? { kind, title: 'Pilih ' + 'ab'[i % 2], choices: ['A', 'B'] } : { kind, title: 'VS ' + 'ab'[i % 2], left: 'lama', right: 'baru' };
  const mog = (n = 6) => Array.from({ length: n }, (_, i) => ({ narration: 'kalimat singkat ' + 'abcdef'[i], shot: 'wide', broll: B(K[i % K.length], i) }));
  it('stickman.svg lolos kontrak id dan dipakai sebagai desain', () => { expect(validateTalentDesign(readFileSync(designFile('stickman'), 'utf8'))).toEqual([]); expect(talentHasDesign('stickman')).toBe(true); expect(talentSvg('stickman')).toMatch(/id="hostg"/); });
  it('mograf: semua adegan berkartu, tanpa shot/mood/gesture, lolos', () => { expect(checkTalentDirection({ talent: 'mograf', scenes: mog() })).toEqual([]); });
  it('mograf: adegan tanpa kartu ditolak', () => { const s = mog(); delete s[2].broll; expect(checkTalentDirection({ talent: 'mograf', scenes: s }).join('|')).toMatch(/wajib satu kartu/); });
  it('mograf: dua kartu sejenis berturut-turut tetap ditolak', () => { const s = mog(); s[1].broll = B('kartu', 1); s[0].broll = B('kartu', 0); expect(checkTalentDirection({ talent: 'mograf', scenes: s }).join('|')).toMatch(/berturut-turut sejenis/); });
  it('stickman memakai aturan cowok/cewek (mood wajib)', () => { const s = mog().map((x, i) => ({ ...x, shot: ['cu', 'mcu', 'wide'][i % 3] })); expect(checkTalentDirection({ talent: 'stickman', scenes: s }).join('|')).toMatch(/mood wajib/); });
  it('stickman drama: lokasi wajib, properti terbatas, lokasi harus berganti', () => {
    const mk = (over) => Array.from({ length: 6 }, (_, i) => ({ narration: 'cerita ' + 'abcdef'[i], shot: ['cu', 'mcu', 'wide'][i % 3], mood: ['netral', 'senyum', 'kaget'][i % 3], gesture: ['diam', 'buka', 'tunjuk'][i % 3], lokasi: i < 3 ? 'rumah' : 'toko', properti: ['ponsel'], ...(over?.(i) ?? {}) }));
    expect(checkTalentDirection({ talent: 'stickman', scenes: mk() })).toEqual([]);
    expect(checkTalentDirection({ talent: 'stickman', scenes: mk((i) => (i === 2 ? { lokasi: undefined } : {})) }).join('|')).toMatch(/wajib lokasi/);
    expect(checkTalentDirection({ talent: 'stickman', scenes: mk(() => ({ lokasi: 'rumah' })) }).join('|')).toMatch(/lokasi tidak pernah berganti/);
    expect(checkTalentDirection({ talent: 'stickman', scenes: mk((i) => (i === 1 ? { properti: ['ponsel', 'jam', 'uang'] } : {})) }).join('|')).toMatch(/maksimal 2/);
  });
  it('rencana dan skema menerima talent baru', () => { for (const t of ['stickman', 'mograf']) { const b = brief(); b.video.talent = t; expect(checkBrief(b, { ...plan, talent: t }).errors.join('|')).not.toMatch(/skema|enum/i); } });
  it('mograf: planSegments memberi kartu seluruh adegan (tanpa A-roll)', () => {
    const sb = { scenes: [{ type: 'talent', seconds: 4, caption: 'satu dua tiga empat', data: { talent: 'mograf', broll: B('kartu', 0) } }, { type: 'talent', seconds: 4, caption: 'lima enam tujuh', data: { talent: 'mograf', broll: B('ikon', 1) } }] };
    const segs = planSegments(sb, talentTiming(sb, null)); expect(segs.every((x) => x.ty === 'B')).toBe(true); expect(segs.length).toBe(2); expect(segs[1].ts).toBeCloseTo(4, 1);
  });
});
