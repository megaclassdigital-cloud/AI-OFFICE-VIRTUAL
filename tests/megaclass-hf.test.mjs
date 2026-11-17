import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { composeHtml } from '../scripts/megaclass/hf-compose.mjs';
import { runChecks, keyPresent } from '../scripts/megaclass/video-doctor.mjs';
import { checkStoryboard } from '../scripts/megaclass/storyboard-checks.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../fixtures/megaclass/${f}`, import.meta.url), 'utf8'));

describe('jalur MP4 HyperFrames', () => {
  const sb = read('storyboard.json');
  const total = sb.scenes.reduce((a, s) => a + s.seconds, 0);
  const html = composeHtml(sb, '/*gsap*/window.gsap=window.gsap||{};');
  it('komposisi punya akar HyperFrames 1080x1920 dengan durasi total', () => {
    expect(html).toContain(`data-composition-id="main" data-start="0" data-duration="${total}" data-width="1080" data-height="1920"`);
    expect(html).toContain('window.__timelines["main"]=tl');
  });
  it('tidak memuat waktu dinding (performance.now / requestAnimationFrame)', () => {
    expect(html).not.toMatch(/performance\.now|requestAnimationFrame/);
  });
});

describe('waktu baca storyboard', () => {
  const brief = read('brief.json');
  it('adegan yang terlalu singkat untuk captionnya ditolak', () => {
    const sb = structuredClone(read('storyboard.json'));
    sb.scenes[1].caption = 'Domain hosting revisi dan perawatan sering tidak dijelaskan sejak awal kepada klien'; // 12 kata -> >= 4 dtk
    sb.scenes[1].seconds = 3;
    const r = checkStoryboard(sb, brief);
    expect(r.errors.some((e) => /waktu baca/.test(e))).toBe(true);
  });
});

describe('doctor lingkungan video', () => {
  it('memberi perbaikan untuk tiap kekurangan wajib dan tidak membocorkan nilai kunci', () => {
    for (const c of runChecks()) {
      if (!c.ok && !c.optional) expect(c.fix).toBeTruthy();
      expect(JSON.stringify(c)).not.toMatch(/sk-[A-Za-z0-9]{10,}/);
    }
    expect(typeof keyPresent('KUNCI_YANG_TIDAK_ADA_XYZ')).toBe('boolean');
  });
});
