// video-verify.mjs — pemeriksaan KODE atas video HASIL render (bukan storyboard): ada gambar, ada audio, 1080x1920, durasi sesuai storyboard.
// Latar: MC-003 (12 Nov 2026) lolos semua pemeriksaan padahal videonya bisu (storyboard tanpa musik/efek, "video tanpa audio tetap sah"). Yang dinilai harus berkas yang benar-benar akan diposting.
import { spawnSync } from 'node:child_process';
import { videoEnv } from './video-doctor.mjs';

/** Murni: JSON keluaran ffprobe (-show_entries stream=codec_type,codec_name,width,height:format=duration -of json) → ringkasan. */
export function parseProbe(json) {
  const streams = json?.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video'); const a = streams.find((s) => s.codec_type === 'audio');
  return { hasVideo: !!v, hasAudio: !!a, audioCodec: a?.codec_name ?? null, videoCodec: v?.codec_name ?? null, width: v?.width ?? null, height: v?.height ?? null, durationSec: Number(json?.format?.duration ?? v?.duration ?? 0) || 0 };
}

/** Jalankan ffprobe pada berkas; null bila tidak terbaca. */
export function probeVideo(file, env = videoEnv()) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,duration:format=duration', '-of', 'json', file], { encoding: 'utf8', env, timeout: 30_000, windowsHide: true });
  try { return parseProbe(JSON.parse(r.stdout)); } catch { return null; }
}

/**
 * Murni: nilai hasil probe. errors = video tidak boleh dipakai (tanpa gambar, resolusi salah, durasi jauh dari storyboard);
 * warnings = catatan untuk owner. Audio yang tidak ada TIDAK menolak berkas (WebM lama tetap sah) tetapi ditandai hasAudio=false:
 * paket penerbitan menolak video faceless bisu (publish-core.validatePackage).
 */
export function judgeVideo(probe, { expectedSec = null, width = 1080, height = 1920 } = {}) {
  const errors = []; const warnings = [];
  if (!probe) return { errors: ['berkas video tidak terbaca ffprobe'], warnings, hasAudio: false, durationSec: 0 };
  if (!probe.hasVideo) errors.push('berkas tidak punya aliran gambar');
  if (probe.hasVideo && (probe.width !== width || probe.height !== height)) errors.push(`resolusi ${probe.width}x${probe.height}, seharusnya ${width}x${height}`);
  if (expectedSec && probe.durationSec > 0) {
    const tol = Math.max(2, expectedSec * 0.1);
    if (Math.abs(probe.durationSec - expectedSec) > tol) errors.push(`durasi ${probe.durationSec.toFixed(1)} dtk menyimpang dari storyboard ${expectedSec} dtk (toleransi ${tol.toFixed(1)} dtk)`);
  }
  if (!probe.hasAudio) warnings.push('video TANPA suara (tidak ada aliran audio); tambahkan musik/efek di storyboard atau aktifkan narasi');
  return { errors, warnings, hasAudio: probe.hasAudio, durationSec: probe.durationSec };
}

/**
 * Murni: GERBANG AUDIO hasil render video Mega (14 Nov 2026). Latar: MC-007 (WebM tanpa aliran audio) dan MC-003 (sangat pelan) sempat "QA lolos"
 * dan sampai ke owner karena audio hanya peringatan. Sekarang video yang dikirim ke QA/owner WAJIB: MP4, ada audio, narasi terbentuk, kenyaringan wajar.
 * video = objek `video` dari render-result.json. Mengembalikan daftar galat (kosong = lolos).
 */
export const AUDIO_MIN_DB = -30; export const AUDIO_MAX_DB = -6;
export function judgeAudio(video) {
  const errors = [];
  if (!video) return ['render-result.json tidak memuat berkas video'];
  if (!/\.mp4$/i.test(video.file ?? '')) errors.push(`berkas final ${video.file ?? '(kosong)'} bukan MP4 bersuara (WebM mesin lama tidak punya audio); render ulang lewat HyperFrames`);
  if (video.audio === false) errors.push('video tidak punya aliran audio');
  else if (video.narrated !== true) errors.push(`narasi tidak terbentuk atau tidak terbukti (narrated=${video.narrated}); TTS gagal atau render lama`);
  if (Number.isFinite(video.meanDb)) { if (video.meanDb < AUDIO_MIN_DB) errors.push(`audio terlalu pelan (${video.meanDb} dB, minimal ${AUDIO_MIN_DB} dB)`); if (video.meanDb > AUDIO_MAX_DB) errors.push(`audio terlalu keras (${video.meanDb} dB, maksimal ${AUDIO_MAX_DB} dB)`); }
  else if (video.audio !== false) errors.push('kenyaringan audio tidak terukur');
  return errors;
}
