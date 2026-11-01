// asset-gate.mjs — gerbang aset gambar untuk tahap Designer (KODE, bukan LLM).
// Designer menulis carousel-design.json + asset-requests.json; kode mencocokkan keduanya, mengambil gambar (capture-asset.mjs),
// dan menahan produksi bila ada aset yang belum asli/belum ada. Tidak ada gambar pengganti.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { scoreResult, MIN_SCORE } from './capture-asset.mjs';

export const ASSET_PREFIX = (identifier) => `runs/${identifier}/assets/`;
export const HOLD_RETRY_MS = 10 * 60_000;
const OK_STATUS = new Set(['captured', 'owner-supplied']); // 'kept' tanpa bukti tidak lagi diterima

/** Slot gambar yang dipakai desain: [{ slide, slot, file }] untuk path runs/<ID>/assets/<berkas>; path brand/ (aset tetap brand kit) diabaikan. */
/** Judul hasil pencarian membuktikan logo milik merek. Merek majemuk ("CNN Google") cukup dibuktikan oleh SALAH SATU kata mereknya, sama seperti saat pengambilan (kueri per kata). */
export function brandProven(a, title) {
  const score = (brand) => scoreResult({ kind: 'brand', brand, query: a.query }, { t: title, murl: a.imageUrl ?? '', purl: '' });
  if (score(a.brand) >= MIN_SCORE.brand) return true;
  const words = String(a.brand ?? '').split(/\s+/).filter((w) => w.length > 1);
  return words.length > 1 && words.some((w) => score(w) >= MIN_SCORE.brand);
}

export function imageSlotsUsed(design, templates, identifier) {
  const used = [];
  for (const s of design?.slides ?? []) {
    const def = templates?.[s.template]?.slots ?? {};
    for (const [slot, value] of Object.entries(s.slots ?? {})) {
      if (def[slot]?.type !== 'image') continue;
      const v = String(value);
      if (v.startsWith(ASSET_PREFIX(identifier))) used.push({ slide: s.index, slot, file: v.slice(ASSET_PREFIX(identifier).length) });
    }
  }
  return used;
}

/** Pencocokan desain <-> permintaan aset. Mengembalikan daftar galat untuk Designer (kosong = cocok). */
export function matchRequests(used, requestsDoc) {
  const errors = [];
  if (!used.length) return errors;
  const reqs = requestsDoc?.requests ?? [];
  const byFile = new Map(reqs.map((r) => [r.file, r]));
  for (const u of used) {
    const r = byFile.get(u.file);
    if (!r) errors.push(`slide ${u.slide}: gambar "${u.file}" belum ada di asset-requests.json (tulis permintaannya: slide, file, kind, query)`);
    // Logo merek yang sama boleh dipakai ulang di slide lain (mis. sampul dan CTA); aset bukan-merek tetap terikat pada satu slide.
    else if (r.slide !== u.slide && !(r.kind === 'brand' && used.some((x) => x.file === u.file && x.slide === r.slide))) errors.push(`asset-requests.json: "${u.file}" bertanda slide ${r.slide}, tetapi dipakai di slide ${u.slide}`);
  }
  return errors;
}

/** Status manifest -> { complete, missing:[{file,status,reason}] }. Hanya captured / owner-supplied / kept yang dianggap ada. */
export function manifestVerdict(manifest, usedFiles) {
  const byFile = new Map((manifest?.assets ?? []).map((a) => [a.file, a]));
  const missing = [];
  for (const f of usedFiles) {
    const a = byFile.get(f);
    if (!a || !OK_STATUS.has(a.status)) missing.push({ file: f, status: a?.status ?? 'missing', reason: a?.reason ?? 'belum diambil' });
  }
  return { complete: missing.length === 0, missing };
}

/** Pesan untuk owner saat produksi ditahan. */
export function holdMessage(identifier, missing) {
  const list = missing.map((m) => `- ${m.file} (${m.status}${m.reason ? `: ${String(m.reason).slice(0, 140)}` : ''})`).join('\n');
  return `Produksi ${identifier} DITAHAN: ${missing.length} gambar asli belum bisa diambil.\n${list}\n` +
    `Cara melanjutkan: taruh gambar asli (screenshot logo/produk) di workspace/inbox/assets/${identifier}/<nama-berkas>, ` +
    `atau bila Google meminta verifikasi, jalankan "node scripts/autopost/social-login.mjs --platform search" lewat PowerShell (jendela Chrome pencarian terbuka; selesaikan verifikasinya sendiri). Pipeline mencoba lagi otomatis.`;
}

/** Tanda tangan isi folder inbox owner (nama + ukuran + waktu ubah), untuk tahu kapan perlu mencoba ulang lebih cepat. */
export function inboxSignature(rootDir, identifier) {
  const dir = path.join(rootDir, 'workspace', 'inbox', 'assets', identifier);
  if (!existsSync(dir)) return '';
  return readdirSync(dir).sort().map((n) => { const st = statSync(path.join(dir, n)); return `${n}:${st.size}:${Math.round(st.mtimeMs)}`; }).join('|');
}

/** Perlu mencoba ambil lagi? Ya bila belum pernah, inbox berubah, atau sudah lewat HOLD_RETRY_MS sejak percobaan terakhir. */
export function shouldRetryCapture(holdState, sig, nowMs) {
  if (!holdState) return true;
  if (holdState.sig !== sig) return true;
  return nowMs - holdState.at >= HOLD_RETRY_MS;
}

export const readHold = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
export const writeHold = (file, state) => writeFileSync(file, JSON.stringify(state) + '\n');

/**
 * Pemeriksaan ketat aset yang dipakai desain (KODE; dipakai gerbang Designer dan finalisasi). Mengembalikan galat berawalan "slide N: ".
 * - tiap gambar runs/<ID>/assets/* wajib tercatat di manifest dengan status captured|owner-supplied|kept, dan berkasnya ada;
 * - logo/merek hasil tangkapan harus punya bukti judul hasil yang memuat nama merek + kata logo (tidak ada merek tebakan);
 * - slide yang saran visualnya menyebut logo/merek tidak boleh memakai aset bertipe foto;
 * - gambar statis brand/ tidak boleh berupa placeholder tata letak.
 */
export function checkAssets({ design, templates, manifest, identifier, carousel = null, rootDir }) {
  const errors = [];
  const byFile = new Map((manifest?.assets ?? []).map((a) => [a.file, a]));
  const ideaOf = new Map((carousel?.slides ?? []).map((s) => [s.index, String(s.visualIdea ?? '')]));
  for (const s of design?.slides ?? []) {
    const def = templates?.[s.template]?.slots ?? {};
    for (const [slot, value] of Object.entries(s.slots ?? {})) {
      if (def[slot]?.type !== 'image') continue;
      const v = String(value);
      if (v.startsWith('brand/')) { if (/placeholder|(^|\/)hero-\d/i.test(v)) errors.push(`slide ${s.index}: gambar "${v}" adalah placeholder tata letak, bukan aset asli`); continue; }
      if (/^runs\//.test(v) && !v.startsWith(ASSET_PREFIX(identifier))) { errors.push(`slide ${s.index}: gambar "${v}" berasal dari run lain; pakai ${ASSET_PREFIX(identifier)}<berkas> (aset dibawa ke run ini)`); continue; }
      if (!v.startsWith(ASSET_PREFIX(identifier))) continue;
      const file = v.slice(ASSET_PREFIX(identifier).length);
      const a = byFile.get(file);
      if (!a || !OK_STATUS.has(a.status)) { errors.push(`slide ${s.index}: gambar "${file}" belum asli (status ${a?.status ?? 'tidak tercatat'})`); continue; }
      const abs = path.join(rootDir, 'workspace', 'agent', 'runs', ...String(identifier).split('/'), 'assets', file);
      if (!existsSync(abs) || statSync(abs).size < 2000) errors.push(`slide ${s.index}: berkas gambar "${file}" tidak ada atau terlalu kecil`);
      if (a.kind === 'brand' && a.status === 'captured') {
        const t = String(a.title ?? '');
        if (!t) errors.push(`slide ${s.index}: logo "${file}" tanpa bukti judul hasil pencarian`);
        else if (!brandProven(a, t)) errors.push(`slide ${s.index}: logo "${file}" tidak terbukti milik merek "${a.brand ?? a.query}" (judul hasil: "${t.slice(0, 80)}")`);
      }
      // Logo EdukasiAI sendiri (slide CTA) berasal dari brand kit, bukan merek pihak lain yang harus ditangkap kode: tidak memicu syarat kind brand/product (kasus EDU-281 slide 8).
      if (/logo|merek|brand/i.test(String(ideaOf.get(s.index) ?? '').replace(/(?:(?:logo|merek|brand)\s+(?:mark\s+)?)?edukasi\s?ai(?:\s+(?:brand|mark|logo|merek))*/gi, '')) && !['brand', 'product'].includes(a.kind)) errors.push(`slide ${s.index}: saran visual menyebut logo/merek, tetapi gambar "${file}" bertipe ${a.kind}; minta kind "brand" atau "product"`);
    }
  }
  return errors;
}
