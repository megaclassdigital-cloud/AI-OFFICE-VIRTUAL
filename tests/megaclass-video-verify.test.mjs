import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseProbe, judgeVideo } from '../scripts/megaclass/video-verify.mjs';
import { defaultSfxPlan } from '../scripts/megaclass/sfx.mjs';
import { validatePackage } from '../scripts/megaclass/publish-core.mjs';
import { checkStoryboard } from '../scripts/megaclass/storyboard-checks.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../fixtures/megaclass/${f}`, import.meta.url), 'utf8'));
const probeOf = (over = {}) => parseProbe({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920 }, { codec_type: 'audio', codec_name: 'aac' }], format: { duration: '21.0' }, ...over });

describe('pemeriksa video hasil render', () => {
  it('video sah: bergambar, bersuara, 1080x1920, durasi cocok', () => {
    const j = judgeVideo(probeOf(), { expectedSec: 21 }); expect(j.errors).toEqual([]); expect(j.warnings).toEqual([]); expect(j.hasAudio).toBe(true);
  });
  it('video BISU (kasus MC-003) ditandai: tidak ditolak berkasnya, tetapi hasAudio=false + peringatan', () => {
    const j = judgeVideo(parseProbe({ streams: [{ codec_type: 'video', codec_name: 'vp8', width: 1080, height: 1920 }], format: { duration: '21' } }), { expectedSec: 21 });
    expect(j.hasAudio).toBe(false); expect(j.errors).toEqual([]); expect(j.warnings.join()).toMatch(/TANPA suara/);
  });
  it('resolusi salah, tanpa gambar, durasi menyimpang, dan berkas tak terbaca ditolak', () => {
    expect(judgeVideo(probeOf({ streams: [{ codec_type: 'video', width: 720, height: 1280 }, { codec_type: 'audio' }] }), {}).errors.join()).toMatch(/resolusi 720x1280/);
    expect(judgeVideo(probeOf({ streams: [{ codec_type: 'audio' }] }), {}).errors.join()).toMatch(/tidak punya aliran gambar/);
    expect(judgeVideo(probeOf(), { expectedSec: 40 }).errors.join()).toMatch(/durasi 21.0 dtk menyimpang/);
    expect(judgeVideo(null).errors.join()).toMatch(/tidak terbaca/);
  });
});

describe('efek suara bawaan (video tidak pernah bisu)', () => {
  it('satu efek per adegan: pop di awal, ding di akhir, waktu naik menurut durasi adegan', () => {
    const sb = { scenes: [{ seconds: 3, transition: 'cut' }, { seconds: 4, transition: 'slide' }, { seconds: 3, transition: 'flash' }, { seconds: 5, transition: 'cut' }] };
    const p = defaultSfxPlan(sb);
    expect(p.map((x) => x.name)).toEqual(['pop', 'whoosh', 'impact', 'ding']);
    expect(p.map((x) => x.at)).toEqual([0.05, 3.05, 7.05, 10.3]);
  });
});

describe('paket penerbitan menolak video bisu', () => {
  const config = { publish: { captionMax: { tiktok: 2200 } } };
  const plan = { format: 'video-faceless', platforms: ['tiktok'] };
  const ok = { slides: [], video: { file: 'MC-003-9x16.mp4', bytes: 3_000_000, audio: true } };
  it('audio=false ditolak; audio=true dan data lama (undefined) lolos', () => {
    expect(validatePackage({ plan, media: { ...ok, video: { ...ok.video, audio: false } }, captionFull: 'isi', config }).join()).toMatch(/tidak bersuara/);
    expect(validatePackage({ plan, media: ok, captionFull: 'isi', config })).toEqual([]);
    expect(validatePackage({ plan, media: { ...ok, video: { file: 'video.webm', bytes: 3_000_000 } }, captionFull: 'isi', config })).toEqual([]);
  });
});

describe('caption tidak boleh menyalin judul di layar', () => {
  const brief = read('brief.json'); const plan = { id: 'MC-001', format: 'video-faceless', cta: 'wa' };
  it('dua adegan atau lebih dengan caption = judul ditolak; satu masih boleh', () => {
    const a = structuredClone(read('storyboard.json')); const withTitle = a.scenes.filter((s) => s.data?.title);
    expect(withTitle.length).toBeGreaterThanOrEqual(2);
    withTitle[0].caption = withTitle[0].data.title; expect(checkStoryboard(a, brief, plan).errors.join()).not.toMatch(/menyalin judul/);
    withTitle[1].caption = withTitle[1].data.title; expect(checkStoryboard(a, brief, plan).errors.join()).toMatch(/menyalin judul/);
  });
});
