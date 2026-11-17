// sfx.mjs — efek suara video Mega dibuat KODE lewat sintesis ffmpeg (tanpa unduhan, tanpa hak cipta, deterministik).
// Video Editor hanya memilih nama + waktu (storyboard.scenes[].sfx); berkas WAV dibuat sekali lalu disimpan di D:\Video-Agent\sfx.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEO_HOME, videoEnv } from './video-doctor.mjs';

export const SFX_DIR = path.join(VIDEO_HOME, 'sfx');
const SR = 44100;
const ev = (expr, d) => `aevalsrc='${expr}':d=${d}:s=${SR}`;
// nama -> graf lavfi (+ filter lanjutan). Dipilih agar tidak menusuk telinga: puncak dibatasi alimiter.
export const SFX = {
  whoosh: { src: `anoisesrc=d=0.8:c=pink:a=0.8:r=${SR}`, af: 'lowpass=f=3500,highpass=f=250,afade=t=in:d=0.4,afade=t=out:st=0.4:d=0.4' },
  pop: { src: ev('sin(2*PI*(1000-5000*t)*t)*exp(-28*t)', 0.18), af: 'volume=0.9' },
  click: { src: ev('(random(0)-0.5)*exp(-260*t)', 0.06), af: 'highpass=f=1200,volume=1.4' },
  impact: { src: ev('sin(2*PI*55*t)*exp(-7*t)+(random(0)-0.5)*exp(-35*t)', 0.7), af: 'lowpass=f=1800,volume=1.1' },
  riser: { src: `anoisesrc=d=1.6:c=white:a=0.7:r=${SR}`, af: 'highpass=f=600,lowpass=f=8000,afade=t=in:d=1.5,afade=t=out:st=1.5:d=0.1' },
  ding: { src: ev('(sin(2*PI*1320*t)+0.5*sin(2*PI*1980*t))*exp(-5*t)*0.6', 1.0), af: 'volume=0.9' },
};

/** Murni: rencana efek suara BAWAAN bila storyboard tidak memuat musik/efek apa pun, supaya video tidak pernah bisu. Efek orisinal buatan kode (bebas lisensi). */
export function defaultSfxPlan(storyboard) {
  const out = []; let t0 = 0; const n = storyboard.scenes.length;
  storyboard.scenes.forEach((s, i) => {
    const name = i === 0 ? 'pop' : i === n - 1 ? 'ding' : s.transition === 'flash' ? 'impact' : s.transition === 'cut' ? 'click' : 'whoosh';
    out.push({ name, at: t0 + (name === 'ding' ? 0.3 : 0.05) });
    t0 += s.seconds;
  });
  return out;
}

/** Pastikan WAV efek ada; kembalikan { ok, file, error }. */
export function ensureSfx(name) {
  const def = SFX[name]; if (!def) return { ok: false, error: `efek "${name}" tidak dikenal` };
  mkdirSync(SFX_DIR, { recursive: true });
  const file = path.join(SFX_DIR, `${name}.wav`);
  if (existsSync(file)) return { ok: true, file };
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', def.src, '-af', `${def.af},alimiter=limit=0.9`, '-ac', '1', '-ar', String(SR), file], { env: videoEnv(), encoding: 'utf8', timeout: 60_000 });
  return r.status === 0 && existsSync(file) ? { ok: true, file } : { ok: false, error: String(r.stderr).trim().split('\n').slice(-2).join(' | ').slice(0, 200) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const n of Object.keys(SFX)) console.log(n, JSON.stringify(ensureSfx(n)));
}
