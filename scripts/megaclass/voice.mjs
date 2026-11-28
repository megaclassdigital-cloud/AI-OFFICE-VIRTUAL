// voice.mjs — narasi untuk video Mega: teks -> WAV lewat backend VoiceStudio LOKAL (http://127.0.0.1:3900, gratis, tanpa akun).
// Tidak ada kunci/akun. Tidak mengunduh model sendiri: bila backend/model belum siap, kembalikan galat yang jelas (tanpa mengarang suara).
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, writeFileSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { videoEnv } from './video-doctor.mjs';

export const VOICE_BASE = process.env.VOICESTUDIO_URL ?? 'http://127.0.0.1:3900';
const get = async (p, ms = 8000) => fetch(VOICE_BASE + p, { signal: AbortSignal.timeout(ms) });

// ── Mesin Gemini TTS (Google AI Studio API). Kunci dibaca dari GEMINI_API_KEY (env atau .env repo); tidak pernah dicetak.
const REPO_ENV = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');
export function geminiKey() {
  // Kunci KHUSUS Mega Class (MEGA_GEMINI_API_KEY); sengaja TIDAK memakai GEMINI_API_KEY milik EdukasiAI.
  for (const name of ['MEGA_GEMINI_API_KEY']) {
    if (process.env[name]) return process.env[name];
    try { const m = new RegExp('^' + name + '=(.+)$', 'm').exec(readFileSync(REPO_ENV, 'utf8')); if (m) return m[1].trim().replace(/^["']|["']$/g, ''); } catch { /* .env tak terbaca */ }
  }
  return null;
}
export const voiceEngine = () => process.env.MEGA_VOICE ?? (geminiKey() ? 'gemini' : 'voicestudio');
const GEM_MODEL = () => process.env.MEGA_GEMINI_TTS_MODEL ?? 'gemini-3.1-flash-tts-preview';
/** Daftar model TTS dicoba berurutan (kuota gratis per model). Model terakhir yang berhasil dipakai lebih dulu agar suara satu video konsisten. */
export const gemModels = () => [...new Set([GEM_MODEL(), ...String(process.env.MEGA_GEMINI_TTS_MODELS ?? 'gemini-2.5-flash-preview-tts,gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts').split(',').map((s) => s.trim()).filter(Boolean)])];
let lastGoodModel = null;
const GEM_VOICE = () => process.env.MEGA_GEMINI_VOICE ?? 'Kore';
/** Suara per talent (14 Nov 2026): sebelumnya SATU preset perempuan (Kore) dipakai juga untuk talent cowok. Dapat ditimpa env MEGA_VOICE_COWOK / MEGA_VOICE_CEWEK. */
export const TALENT_VOICES = { cowok: 'Puck', cewek: 'Kore', stickman: 'Puck', mograf: 'Kore' };
export const voiceForTalent = (talent) => (talent === 'cowok' || talent === 'stickman' ? process.env.MEGA_VOICE_COWOK : talent === 'cewek' || talent === 'mograf' ? process.env.MEGA_VOICE_CEWEK : null) ?? TALENT_VOICES[talent] ?? GEM_VOICE();
const wavFromPcm = (pcm, rate = 24000) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); };
const probeSeconds = (file) => { const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { env: videoEnv(), encoding: 'utf8' }); const n = Number(String(p.stdout ?? '').trim()); return Number.isFinite(n) && n > 0 ? n : 0; };
async function synthesizeGemini({ text, out, voice = GEM_VOICE(), style = '', model: pinned = null }) { // tanpa instruksi gaya: diuji 12 Nov 2026, instruksi di depan teks ikut DIBACAKAN (4,2 dtk -> 13,4 dtk); bahasa dikenali dari teks
  const key = geminiKey(); if (!key) return { ok: false, error: 'GEMINI_API_KEY tidak ada (.env)' };
  const body = JSON.stringify({ contents: [{ parts: [{ text: style + text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } });
  let last = 'tidak ada percobaan';
  // Kuota gratis dihitung PER MODEL: saat satu model 429, coba model berikutnya (tanpa menunggu); jeda hanya setelah semua model penuh.
  const models = pinned ? [pinned] : gemModels(); let mi = Math.max(0, models.indexOf(lastGoodModel)); let rotated = 0; // pinned: model dikunci per video (suara tidak boleh berganti di tengah video)
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const model = models[mi % models.length];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: Buffer.from(body, 'utf8'), signal: AbortSignal.timeout(120_000) });
      if (r.status === 429 || r.status >= 500) {
        last = `Gemini ${r.status} (${model})`; if (pinned && attempt >= 2) break; // model terkunci: dua percobaan lalu serahkan ke penutup rotasi seluruh video
         mi++; rotated++; attempt--; // rotasi tidak menghabiskan percobaan
        if (rotated >= models.length) { rotated = 0; attempt += 1; await new Promise((res) => setTimeout(res, 25_000 * attempt)); } // semua model penuh: jeda lalu putaran baru
        continue;
      }
      lastGoodModel = model;
      const j = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, error: `Gemini ${r.status}: ${String(j?.error?.message ?? '').slice(0, 200)}` };
      const part = j?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data); if (!part) return { ok: false, error: 'Gemini tidak mengembalikan audio' };
      const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? '')?.[1] ?? 24000);
      mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, wavFromPcm(Buffer.from(part.inlineData.data, 'base64'), rate));
      const seconds = probeSeconds(out); if (!seconds) return { ok: false, error: 'audio Gemini tidak terbaca ffprobe' };
      return { ok: true, file: out, seconds, engine: 'gemini', model, voice };
    } catch (e) { last = String(e?.message ?? e); }
  }
  return { ok: false, error: last };
}

/** Status backend: { up, voices[] , error? }. */
export async function voiceStatus() {
  if (voiceEngine() === 'gemini') return geminiKey() ? { up: true, voices: [GEM_VOICE()], engine: 'gemini' } : { up: false, error: 'GEMINI_API_KEY tidak ada' };
  try {
    const h = await get('/health', 4000); if (!h.ok) return { up: false, error: `health ${h.status}` };
    let voices = []; try { const r = await get('/v1/audio/voices'); if (r.ok) { const j = await r.json(); voices = (Array.isArray(j) ? j : j.voices ?? j.data ?? []).map((v) => v.id ?? v.name ?? String(v)); } } catch { /* daftar suara opsional */ }
    return { up: true, voices };
  } catch (e) { return { up: false, error: String(e?.message ?? e) }; }
}

const voice_gem = (v) => (v && /^[A-Z][a-z]+$/.test(v) ? v : undefined); // nama suara prebuilt Gemini diawali huruf besar (Puck, Kore); 'alloy' dst. milik VoiceStudio

/** Narasi satu adegan -> file WAV. Mengembalikan { ok, file, seconds, error }. Durasi diukur ffprobe (bukan ditebak). */
export async function synthesize({ text, voice = process.env.VOICESTUDIO_VOICE ?? 'alloy', out, speed = 1, model = null }) {
  const t = String(text ?? '').trim(); if (!t) return { ok: false, error: 'teks kosong' };
  if (voiceEngine() === 'gemini') return synthesizeGemini({ text: t, out, voice: process.env.MEGA_GEMINI_VOICE ?? voice_gem(voice), model });
  try {
    const r = await fetch(VOICE_BASE + '/v1/audio/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ model: 'tts-1', voice, input: t, response_format: 'wav', speed }), 'utf8'), signal: AbortSignal.timeout(180_000) });
    if (!r.ok) return { ok: false, error: `VoiceStudio ${r.status}: ${(await r.text()).slice(0, 200)}` };
    const buf = Buffer.from(await r.arrayBuffer()); mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, buf);
    if (statSync(out).size < 2000) return { ok: false, error: 'berkas audio terlalu kecil (bukan audio sah)' };
    const env = videoEnv(); const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', out], { env, encoding: 'utf8' });
    const seconds = Number(String(p.stdout ?? '').trim()); if (!Number.isFinite(seconds) || seconds <= 0) return { ok: false, error: 'ffprobe tidak bisa membaca audio hasil' };
    return { ok: true, file: out, seconds };
  } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}

/** Talent video (dari adegan storyboard bertipe talent) atau null. */
export const talentOf = (sb) => (sb?.scenes ?? []).map((x) => x?.data?.talent).find((t) => ['cowok', 'cewek', 'stickman', 'mograf'].includes(t)) ?? null;

/**
 * Satu narasi per adegan storyboard (caption dibaca apa adanya). SATU suara dan SATU model TTS per video:
 * - voice dari talent (cowok/cewek), dicatat bersama model di <dir>/voice-lock.json;
 * - berkas lama hanya dipakai ulang bila teks DAN lock (voice+model) sama; selain itu direkam ulang (MC-010: adegan 1-3 dan 4-8 dari model berbeda, suara bercampur);
 * - bila model terkunci kehabisan kuota, SELURUH video diulang dengan model berikutnya (bukan campuran).
 * Berhenti pada galat pertama yang bukan kuota.
 */
/** Nada dasar median (Hz) sebuah WAV PCM16 mono lewat autokorelasi; 0 bila tak terukur. Dipakai gerbang konsistensi suara (R-SUARA). */
export function medianF0(file) {
  try {
    const b = readFileSync(file); let o = 12; let sr = 24000; let data = 44;
    while (o < b.length - 8) { const id = b.toString('ascii', o, o + 4); const sz = b.readUInt32LE(o + 4); if (id === 'fmt ') sr = b.readUInt32LE(o + 12); if (id === 'data') { data = o + 8; break; } o += 8 + sz; }
    const n = Math.floor((b.length - data) / 2); const x = new Float32Array(n); for (let k = 0; k < n; k++) x[k] = b.readInt16LE(data + 2 * k) / 32768;
    const win = Math.floor(sr * 0.04); const hop = Math.floor(sr * 0.02); const lo = Math.floor(sr / 400); const hi = Math.floor(sr / 70); const f0 = [];
    for (let s0 = 0; s0 + win + hi < n; s0 += hop) {
      let e = 0; for (let k = 0; k < win; k++) e += x[s0 + k] * x[s0 + k]; if (e / win < 0.0005) continue;
      let best = 0; let bl = 0; for (let l = lo; l <= hi; l++) { let c = 0; for (let k = 0; k < win; k++) c += x[s0 + k] * x[s0 + k + l]; if (c > best) { best = c; bl = l; } }
      if (bl && best / e > 0.5) f0.push(sr / bl);
    }
    f0.sort((p, q) => p - q); return f0.length >= 20 ? f0[Math.floor(f0.length / 2)] : 0;
  } catch { return 0; }
}
/** Indeks rekaman yang nadanya menyimpang > tol dari median semua rekaman (suara berganti di tengah video). Murni. */
export function voiceOutliers(medians, tol = 0.28) {
  const ok = medians.filter((m) => m > 0).sort((p, q) => p - q); if (ok.length < 3) return [];
  const ref = ok[Math.floor(ok.length / 2)]; return medians.map((m, i) => (m > 0 && Math.abs(m / ref - 1) > tol ? i : -1)).filter((i) => i >= 0);
}

export async function narrateStoryboard(sb, dir, opts = {}) {
  const st = await voiceStatus(); if (!st.up) return { ok: false, error: `backend VoiceStudio belum hidup di ${VOICE_BASE}: ${st.error ?? ''}` };
  const gem = voiceEngine() === 'gemini'; const talent = talentOf(sb);
  const voice = opts.voice ?? (gem ? voiceForTalent(talent) : (process.env.VOICESTUDIO_VOICE ?? 'alloy'));
  const lockFile = path.join(dir, 'voice-lock.json'); const readLock = () => { try { return JSON.parse(readFileSync(lockFile, 'utf8')); } catch { return null; } };
  const candidates = gem ? gemModels() : [null]; const prev = readLock();
  const order = gem && prev?.voice === voice && candidates.includes(prev.model) ? [prev.model, ...candidates.filter((m) => m !== prev.model)] : candidates;
  let lastErr = 'tidak ada percobaan'; let files = [];
  for (const model of order) {
    const lock = { voice, model, engine: gem ? 'gemini' : 'voicestudio', talent };
    const cur = readLock(); const same = cur && cur.voice === lock.voice && cur.model === lock.model && cur.engine === lock.engine;
    mkdirSync(dir, { recursive: true }); writeFileSync(lockFile, JSON.stringify(lock));
    files = []; let quota = false;
    for (let i = 0; i < sb.scenes.length; i++) {
      const base = path.join(dir, `narasi-${String(i + 1).padStart(2, '0')}`); const cap = sb.scenes[i].caption;
      if (same && existsSync(base + '.wav') && existsSync(base + '.txt') && readFileSync(base + '.txt', 'utf8') === cap) { const sec = probeSeconds(base + '.wav'); if (sec) { files.push({ scene: i, ok: true, file: base + '.wav', seconds: sec, cached: true, voice, model }); continue; } }
      const r = await synthesize({ text: cap, out: base + '.wav', ...opts, voice, model });
      if (!r.ok) { lastErr = `adegan ${i + 1}: ${r.error}`; quota = gem && /Gemini (429|5\d\d)/.test(r.error); break; }
      writeFileSync(base + '.txt', cap); files.push({ scene: i, ...r });
    }
    if (files.length === sb.scenes.length) {
      // R-SUARA: Gemini TTS kadang berpindah ke suara lain (mis. perempuan) di tengah video walau voice terkunci. Ukur nada tiap rekaman; rekam ulang yang menyimpang.
      for (let round = 0; round < 3; round++) {
        const bad = voiceOutliers(files.map((f) => medianF0(f.file))); if (!bad.length) break;
        for (const i of bad) {
          const base = path.join(dir, `narasi-${String(i + 1).padStart(2, '0')}`); const r = await synthesize({ text: sb.scenes[i].caption, out: base + '.wav', ...opts, voice, model });
          if (r.ok) files[i] = { scene: i, ...r };
        }
      }
      const left = voiceOutliers(files.map((f) => medianF0(f.file)));
      if (left.length) return { ok: false, error: `suara adegan ${left.map((i) => i + 1).join(', ')} menyimpang dari suara video (nada beda jauh; kemungkinan berganti ke suara lain). Render diulang, bukan kesalahan editor`, files };
      return { ok: true, files, voice, model, talent };
    }
    if (!quota) return { ok: false, error: lastErr, files };
    // kuota model ini habis: buang rekaman model ini agar tidak tercampur, lalu ulang SEMUA adegan dengan model berikutnya
    for (let i = 0; i < sb.scenes.length; i++) try { fs.unlinkSync(path.join(dir, `narasi-${String(i + 1).padStart(2, '0')}.txt`)); } catch { /* belum ada */ }
  }
  return { ok: false, error: lastErr, files };
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
  const s = await voiceStatus(); console.log(JSON.stringify(s));
  if (s.up && process.argv[2]) { const r = await synthesize({ text: process.argv.slice(2).join(' '), out: path.resolve('D:/Video-Agent/voice-tes/tes.wav') }); console.log(JSON.stringify(r)); }
}
