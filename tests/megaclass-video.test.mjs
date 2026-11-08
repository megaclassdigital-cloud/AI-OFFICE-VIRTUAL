import { describe, it, expect, vi } from 'vitest';
const OUT = vi.hoisted(() => { const fs = require('node:fs'); const os = require('node:os'); const p = require('node:path'); const d = fs.mkdtempSync(p.join(os.tmpdir(), 'mc-video-')); process.env.AAO_MEGACLASS_DIR = d; return d; });
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { checkStoryboard } from '../scripts/megaclass/storyboard-checks.mjs';
import { renderStoryboard } from '../scripts/megaclass/video-scenes.mjs';
import { newJob, step, designStage, STAGES } from '../scripts/megaclass/pipeline-core.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../fixtures/megaclass/${f}`, import.meta.url), 'utf8'));
const brief = read('brief.json'); const sb = () => structuredClone(read('storyboard.json'));
const plan = { id: 'MC-001', format: 'video-faceless', cta: 'wa' };

describe('checkStoryboard', () => {
  it('storyboard contoh lolos', () => { const r = checkStoryboard(sb(), brief, plan); expect(r.errors).toEqual([]); expect(r.ok).toBe(true); });
  it('adegan pertama harus hook, terakhir cta bila CTA wa', () => {
    const a = sb(); a.scenes[0].type = 'ikon'; a.scenes[0].data = { icon: 'alert' }; expect(checkStoryboard(a, brief, plan).errors.join()).toMatch(/pertama harus bertipe "hook"/);
    const b = sb(); b.scenes.pop(); b.scenes.push({ ...sb().scenes[1], seconds: 8 }); expect(checkStoryboard(b, brief, plan).errors.join()).toMatch(/terakhir harus bertipe "cta"/);
  });
  it('menolak angka yang tidak ada di brief, nomor telepon, caption kepanjangan, durasi di luar batas', () => {
    const a = sb(); a.scenes[0].data.title = 'Biaya naik 4500 persen'; expect(checkStoryboard(a, brief, plan).errors.join()).toMatch(/angka "4500" tidak ada di brief/);
    const b = sb(); b.scenes[1].caption = 'Hubungi 0898-7633-469 sekarang'; expect(checkStoryboard(b, brief, plan).errors.join()).toMatch(/nomor telepon/);
    const c = sb(); c.scenes[1].caption = 'x'.repeat(100); expect(checkStoryboard(c, brief, plan).errors.join()).toMatch(/caption 100 > 80/);
    const d = sb(); d.scenes.forEach((s) => { s.seconds = 3; }); expect(checkStoryboard(d, brief, plan).errors.join()).toMatch(/durasi video 15 dtk/);
  });
  it('kata sorotan harus ada di caption; skema ditegakkan', () => {
    const a = sb(); a.scenes[0].highlight = ['tidak-ada']; expect(checkStoryboard(a, brief, plan).errors.join()).toMatch(/sorotan "tidak-ada" tidak ada di caption/);
    const b = sb(); b.scenes[0].type = 'aneh'; expect(checkStoryboard(b, brief, plan).ok).toBe(false);
  });
});

describe('jalur video: Video Editor menggantikan Designer', () => {
  it('designStage menurut format', () => { expect(designStage('video-faceless')).toBe('video-editor'); expect(designStage('carousel')).toBe('designer'); expect(STAGES).toContain('video-editor'); });
  it('scriptwriter selesai -> Video Editor (video) atau Designer (carousel)', () => {
    for (const [format, next] of [['video-faceless', 'video-editor'], ['carousel', 'designer']]) {
      const j0 = { ...newJob({ id: 'MC-001', nowMs: 0 }), phase: 'running', stageIndex: STAGES.indexOf('scriptwriter'), stageIssueId: 'i1', stageStartedMs: 0 };
      const r = step(j0, { nowMs: 10, format, stage: { status: 'in_review' }, output: { ok: true } });
      expect(r.actions[0]).toMatchObject({ type: 'createStage', stage: next });
    }
  });
  it('QA minta kembali ke "designer" -> video diarahkan ke Video Editor', () => {
    const j0 = { ...newJob({ id: 'MC-001', nowMs: 0 }), phase: 'running', stageIndex: STAGES.indexOf('qa'), stageIssueId: 'i1', stageStartedMs: 0 };
    const r = step(j0, { nowMs: 10, format: 'video-faceless', stage: { status: 'in_review' }, output: { ok: false, qaReturn: { to: 'designer', notes: ['kurang kontras'] } } });
    expect(r.actions[0]).toMatchObject({ type: 'createStage', stage: 'video-editor' });
  });
  it('render gagal dikembalikan ke Video Editor untuk video', () => {
    const j0 = { ...newJob({ id: 'MC-001', nowMs: 0 }), phase: 'rendering' };
    const r = step(j0, { nowMs: 10, format: 'video-faceless', render: { ok: false, errors: ['x'] } });
    expect(r.actions[0]).toMatchObject({ type: 'createStage', stage: 'video-editor' });
  });
});

describe('renderStoryboard (tanpa video)', () => {
  it('merender semua tipe adegan, gerak terdeteksi, hasil ditulis', async () => {
    const b = structuredClone(brief); b.hook = 'Serangan 376079 tercatat dalam 24 jam';
    const s = {
      id: 'MC-001', format: 'video-faceless', palette: 'navy', scenes: [
        { type: 'hook', seconds: 5, label: 'Biaya website', caption: 'Biaya website sebenarnya jarang dibahas', highlight: ['jarang'], data: { title: 'Biaya website sebenarnya jarang dibahas', icon: 'alert' } },
        { type: 'angka', seconds: 6, label: 'Angka', caption: 'Angka yang tercatat', highlight: ['tercatat'], transition: 'flash', data: { value: '376.079', unit: 'tercatat dalam 24 jam', source: 'Sumber contoh' } },
        { type: 'bar', seconds: 6, label: 'Perbandingan', caption: 'Perbandingan biaya', transition: 'slide', palette: 'teal', data: { bars: [{ label: 'Tanpa rincian', value: 90, text: 'tinggi' }, { label: 'Dengan rincian', value: 40, text: 'jelas' }] } },
        { type: 'ikon', seconds: 5, label: 'Rincian', caption: 'Domain, hosting, revisi', transition: 'zoom', palette: 'terang', data: { icon: 'checklist', title: 'Rincian jelas', callouts: ['Domain', 'Hosting'] } },
        { type: 'cta', seconds: 5, label: 'Tanya kami', caption: 'Tanya kami', data: { title: 'Tanya kami untuk rincian jelas' } },
      ],
    };
    const dir = path.join(OUT, 'render');
    const r = await renderStoryboard({ storyboard: s, brief: b, plan, outDir: dir, withVideo: false });
    expect(r.errors).toEqual([]); expect(r.ok).toBe(true); expect(r.files).toHaveLength(5);
    expect(existsSync(path.join(dir, 'contact-sheet.png'))).toBe(true); expect(existsSync(path.join(dir, 'render-result.json'))).toBe(true);
  }, 170_000);
  it('teks yang tidak muat ditolak, bukan dipotong', async () => {
    const s = sb(); s.scenes[0].data.title = 'Kata '.repeat(27).trim(); // 134 karakter ≤ 140, tetapi banyak baris
    s.scenes[0].data.subtitle = 'Penjelasan '.repeat(14).trim();
    const r = await renderStoryboard({ storyboard: s, brief, plan, outDir: path.join(OUT, 'render-bad'), withVideo: false });
    expect(r.ok).toBe(false); expect(r.errors.join()).toMatch(/tidak muat|melewati/);
  }, 170_000);
});
