// audio-mix.mjs — campur narasi (Gemini TTS atau VoiceStudio) + backsound pilihan Video Editor (satu atau beberapa trek) + efek suara ke MP4.
// Dikerjakan KODE (ffmpeg), bukan LLM. Video Editor menentukan sound.file / sound.tracks[] (yang ia unduh ke D:\Video-Agent\music\<ID>\...),
// volume, dan scenes[].sfx (nama + waktu); kode memasang rasio volume dan ducking (musik turun otomatis saat narasi berbunyi) supaya klop.
// Gagal = peringatan; video tanpa audio tetap sah.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { VIDEO_HOME, videoEnv } from './video-doctor.mjs';
import { narrateStoryboard } from './voice.mjs';
import { ensureSfx, defaultSfxPlan } from './sfx.mjs';

const MUSIC_ROOT = path.join(VIDEO_HOME, 'music');
const run = (args, ms = 300_000) => spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { env: videoEnv(), encoding: 'utf8', timeout: ms });
const probe = (f) => { const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f], { env: videoEnv(), encoding: 'utf8' }); const n = Number(String(p.stdout).trim()); return Number.isFinite(n) ? n : 0; };
const clampNum = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

/** File musik harus berada di bawah D:\Video-Agent\music (agen tidak boleh menunjuk berkas sembarang). */
export function resolveMusic(file) {
  if (!file) return null;
  const p = path.resolve(String(file)); const root = path.resolve(MUSIC_ROOT) + path.sep;
  return p.toLowerCase().startsWith(root.toLowerCase()) && existsSync(p) ? p : null;
}

/** Backsound UNGGAHAN OWNER (owner 21 Nov 2026): owner menaruh audio atau video di music/owner-uploads/. Nama <ID>.ext (mis. MC-011.mp4) khusus satu konten; umum.ext dipakai semua video tanpa berkas khusus.
 *  Diedit kode menjadi pelengkap pelan: volume 10-20% (bawaan 15%) dan turun otomatis saat narasi berbunyi. Berkas tanpa jalur audio dilewati. Mengembalikan {file, title} atau null. */
export const OWNER_UPLOAD_DIR = path.join(MUSIC_ROOT, 'owner-uploads');
export const OWNER_BACKSOUND_VOL = 0.15;
const OWNER_EXT = /\.(mp3|wav|m4a|aac|ogg|flac|mp4|mov|webm|mkv)$/i;
const hasAudio = (f) => { const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f], { env: videoEnv(), encoding: 'utf8' }); return /audio/.test(String(p.stdout)); };
export function ownerBacksound(id, dir = OWNER_UPLOAD_DIR, audioCheck = hasAudio) {
  try {
    if (!existsSync(dir)) return null;
    const names = readdirSync(dir).filter((n) => OWNER_EXT.test(n));
    const base = (n) => n.replace(OWNER_EXT, '').toLowerCase();
    const pick = (want) => names.filter((n) => base(n) === want).sort()[0];
    for (const want of [String(id ?? '').toLowerCase(), 'umum']) { if (!want) continue; const n = pick(want); if (n && audioCheck(path.join(dir, n))) return { file: path.join(dir, n), title: n }; }
  } catch { /* folder tak terbaca: abaikan */ }
  return null;
}

/** Backsound bawaan (R-BACKSOUND): video bernarasi tanpa musik terasa kosong. Bila editor tidak memilih trek, kode memilih satu dari pool berlisensi (music/ab-pool/pool.json, CC BY: kredit WAJIB di caption)
 *  secara deterministik menurut id konten. Volume jauh di bawah narasi (0,09) dan musik otomatis turun saat narasi berbunyi. Matikan dengan MEGA_BACKSOUND=off. */
export function defaultBacksound(id, poolFile = path.join(MUSIC_ROOT, 'ab-pool', 'pool.json')) {
  try {
    if (process.env.MEGA_BACKSOUND === 'off' || !existsSync(poolFile)) return null;
    const pool = JSON.parse(readFileSync(poolFile, 'utf8')).filter((p) => p.file && existsSync(p.file) && !/tegang|misterius/i.test(p.mood ?? '')); if (!pool.length) return null; // suasana tegang tak cocok untuk edukasi UMKM
    let h = 0; for (const ch of String(id ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return pool[h % pool.length];
  } catch { return null; }
}

/** Tambahkan audio ke mp4. Mengembalikan { ok, output, warnings[], narrated, music, sfx }. */
export async function addAudio({ video, storyboard, workDir }) {
  const warnings = []; mkdirSync(workDir, { recursive: true });
  const total = probe(video); if (!total) return { ok: false, warnings: ['video tidak terbaca untuk pencampuran audio'] };
  const sound = storyboard.sound ?? {};
  const musicFile = resolveMusic(sound.file); if (sound.file && !musicFile) warnings.push(`backsound ${sound.file} tidak ada atau di luar ${MUSIC_ROOT}; diabaikan`);
  // Narasi AKTIF secara bawaan (13 Nov 2026: video tanpa suara ditolak owner); matikan dengan MEGA_NARRATION=off.
  const nar = process.env.MEGA_NARRATION !== 'off' ? await narrateStoryboard(storyboard, workDir) : { ok: false, error: 'narasi dimatikan', silent: true };
  if (!nar.ok && !nar.silent) warnings.push(`narasi tidak dibuat: ${nar.error}`);

  // Efek suara: dibuat kode (sfx.mjs); waktu = awal adegan + at (dibatasi di dalam adegan).
  const sfxItems = []; let t0 = 0;
  storyboard.scenes.forEach((s) => { for (const e of s.sfx ?? []) { const r = ensureSfx(e.name); if (!r.ok) { warnings.push(`sfx ${e.name}: ${r.error}`); continue; } sfxItems.push({ file: r.file, at: t0 + Math.min(Math.max(0, e.at), Math.max(0, s.seconds - 0.2)) }); } t0 += s.seconds; });
  // Trek musik: sound.file (sepanjang video) + sound.tracks[] (bertahap, menurut waktu video).
  const tracks = [];
  if (musicFile) tracks.push({ file: musicFile, vol: clampNum(sound.musicVolume, 0.04, 0.4, 0.16), start: clampNum(sound.startSec, 0, 600, 0), at: 0, until: total });
  for (const t of sound.tracks ?? []) {
    const f = resolveMusic(t.file); if (!f) { warnings.push(`trek ${t.file} tidak ada atau di luar ${MUSIC_ROOT}; diabaikan`); continue; }
    const at = clampNum(t.at, 0, total - 1, 0);
    tracks.push({ file: f, vol: clampNum(t.volume, 0.04, 0.5, 0.16), start: clampNum(t.startSec, 0, 600, 0), at, until: Math.max(at + 1, clampNum(t.until, 1, total, total)) });
  }
  // Backsound unggahan owner menggantikan pilihan editor/bawaan: pelengkap pelan 10-20% (bawaan 15%), turun otomatis saat narasi.
  const ownerBed = ownerBacksound(storyboard.id);
  if (ownerBed) { tracks.length = 0; tracks.push({ file: ownerBed.file, vol: clampNum(sound.ownerVolume, 0.1, 0.2, OWNER_BACKSOUND_VOL), start: 0, at: 0, until: total }); warnings.push(`backsound unggahan owner: ${ownerBed.title}; volume ${Math.round(clampNum(sound.ownerVolume, 0.1, 0.2, OWNER_BACKSOUND_VOL) * 100)}% dan turun otomatis saat narasi berbunyi`); }
  let bedCredit = null;
  if (nar.ok && !tracks.length && !ownerBed) { const bed = defaultBacksound(storyboard.id); if (bed) { tracks.push({ file: bed.file, vol: 0.09, start: 0, at: 0, until: total }); bedCredit = bed.title; warnings.push(`backsound bawaan: ${bed.title}; volume 0,09 di bawah narasi dan turun otomatis saat bicara. WAJIB cantumkan kredit di caption saat posting`); } }
  if (!nar.ok && !tracks.length && !sfxItems.length) { // storyboard tanpa musik/efek: pasang efek bawaan kode supaya video tidak bisu
    for (const e of defaultSfxPlan(storyboard)) { const r = ensureSfx(e.name); if (r.ok) sfxItems.push({ file: r.file, at: e.at }); }
    if (sfxItems.length) warnings.push('storyboard tanpa musik/efek: efek suara bawaan kode dipasang di pergantian adegan');
  }
  if (!nar.ok && !tracks.length && !sfxItems.length) return { ok: false, warnings: [...warnings, 'tidak ada audio untuk dipasang; video tanpa suara'] };

  const inputs = ['-i', video]; const filters = []; let idx = 1;
  if (nar.ok) {
    const labels = []; let t = 0;
    for (const f of nar.files) {
      const sceneSec = storyboard.scenes[f.scene].seconds; const speed = f.seconds > sceneSec - 0.2 ? Math.min(1.3, f.seconds / (sceneSec - 0.2)) : 1;
      if (f.seconds / speed > sceneSec) warnings.push(`adegan ${f.scene + 1}: narasi ${f.seconds.toFixed(1)} dtk melebihi adegan ${sceneSec} dtk (dipercepat ${speed.toFixed(2)}x, tetap terpotong); perpanjang seconds atau pendekkan caption`);
      inputs.push('-i', f.file);
      filters.push(`[${idx}:a]${speed > 1.01 ? `atempo=${speed.toFixed(3)},` : ''}aresample=44100,adelay=${Math.round((t + 0.15) * 1000)}|${Math.round((t + 0.15) * 1000)}[n${idx}]`);
      labels.push(`[n${idx}]`); idx++; t += sceneSec;
    }
    filters.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0,apad[nar]`);
  }
  const mlabels = [];
  for (const tr of tracks) {
    const dur = tr.until - tr.at; const ms = Math.round(tr.at * 1000);
    inputs.push('-ss', String(tr.start), '-stream_loop', '-1', '-i', tr.file);
    filters.push(`[${idx}:a]aresample=44100,atrim=0:${dur.toFixed(2)},asetpts=PTS-STARTPTS,volume=${tr.vol},afade=t=in:d=0.6,afade=t=out:st=${Math.max(0, dur - 1.2).toFixed(2)}:d=1.2,adelay=${ms}|${ms}[m${idx}]`);
    mlabels.push(`[m${idx}]`); idx++;
  }
  const slabels = []; const sv = clampNum(sound.sfxVolume, 0.1, 1, 0.55);
  for (const e of sfxItems) { const ms = Math.round(e.at * 1000); inputs.push('-i', e.file); filters.push(`[${idx}:a]aresample=44100,volume=${sv},adelay=${ms}|${ms}[s${idx}]`); slabels.push(`[s${idx}]`); idx++; }
  const finals = [];
  if (mlabels.length) filters.push(mlabels.length > 1 ? `${mlabels.join('')}amix=inputs=${mlabels.length}:normalize=0[mus]` : `${mlabels[0]}anull[mus]`);
  if (slabels.length) { filters.push(slabels.length > 1 ? `${slabels.join('')}amix=inputs=${slabels.length}:normalize=0[sfx]` : `${slabels[0]}anull[sfx]`); finals.push('[sfx]'); }
  if (nar.ok && mlabels.length && sound.duck !== false) { filters.push('[nar]asplit=2[n1][n2]', '[mus][n1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[duck]'); finals.push('[duck]', '[n2]'); }
  else { if (mlabels.length) finals.push('[mus]'); if (nar.ok) finals.push('[nar]'); }
  // alimiter: penjumlahan narasi + musik + efek (normalize=0) bisa menyentuh 0 dB dan pecah; batasi puncak ~ -0,6 dB.
  filters.push(finals.length > 1 ? `${finals.join('')}amix=inputs=${finals.length}:normalize=0:duration=longest,alimiter=limit=0.85:level=0[mix]` : `${finals[0]}alimiter=limit=0.85:level=0[mix]`);

  const out = video.replace(/\.mp4$/i, '') + '-audio.mp4';
  const r = run([...inputs, '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(total), '-movflags', '+faststart', out]);
  if (r.status !== 0 || !existsSync(out)) return { ok: false, warnings: [...warnings, `ffmpeg gagal mencampur audio: ${String(r.stderr).trim().split('\n').slice(-2).join(' | ').slice(0, 240)}`] };
  // Bukti: audio benar-benar ada dan tidak senyap.
  const vd = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { env: videoEnv(), encoding: 'utf8' });
  const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(String(vd.stderr))?.[1]);
  if (Number.isFinite(mean) && mean < -55) warnings.push(`audio hampir senyap (mean ${mean} dB)`);
  return { ok: true, output: out, warnings, narrated: nar.ok, music: tracks.length, musicCredit: bedCredit, sfx: sfxItems.length, meanDb: Number.isFinite(mean) ? mean : null };
}
