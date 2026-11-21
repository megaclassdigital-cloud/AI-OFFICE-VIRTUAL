// plan-core.mjs — logika MURNI rencana konten Mega Class Digital (ADR-0007). Tanpa LLM, tanpa jaringan, tanpa berkas.
// Manager (LLM) menyusun rencana; KODE ini memvalidasi: komposisi funnel, slot BOFU tiap minggu, hipotesis wajib,
// aturan satu variabel per eksperimen, dan menilai sel uji (lanjut / hentikan / uji-lagi / belum-cukup-data).
import { validate } from '../../schemas/validate.mjs';

const cutWords = (s, n) => { if (s.length <= n) return s; const t = s.slice(0, n - 1); const i = t.lastIndexOf(' '); return (i > n * 0.6 ? t.slice(0, i) : t).replace(/[\s,;:.\-]+$/, '') + '.'; };
const LIMITS = { hypothesis: 400, sistem: 40, masalahAudiens: 200, tren: 200 };
const SUMBER_LIMITS = { judul: 160, url: 400, terbit: 40, ringkasan: 500 };
/**
 * Perbaikan MEKANIS draf rencana sebelum validasi (agen LLM sering melampaui batas panjang kolom dan itu memblokir seluruh rencana 3x).
 * Hanya memotong teks yang melebihi batas skema di batas kata; isi lain tidak diubah. Murni. Mengembalikan salinan.
 */
export function repairPlanItems(items) {
  if (!Array.isArray(items)) return items;
  return items.map((it) => {
    if (!it || typeof it !== 'object') return it;
    const o = { ...it };
    if ('experiment' in o && (o.experiment === null || typeof o.experiment !== 'object' || Array.isArray(o.experiment) || !o.experiment.id || !o.experiment.variable)) delete o.experiment; // opsional; nilai rusak (null/teks) memblokir seluruh rencana
    for (const [k, n] of Object.entries(LIMITS)) if (typeof o[k] === 'string') o[k] = cutWords(o[k].replace(/\s+/g, ' ').trim(), n);
    if (Array.isArray(o.sumber)) o.sumber = o.sumber.map((s) => { if (!s || typeof s !== 'object') return s; const x = { ...s }; for (const [k, n] of Object.entries(SUMBER_LIMITS)) if (typeof x[k] === 'string' && k !== 'url') x[k] = cutWords(x[k], n); return x; });
    return o;
  });
}

/**
 * Murni: pastikan tiap minggu punya minimal 1 BOFU. Manager LLM sering melupakannya dan itu memblokir seluruh rencana.
 * Bila sebuah minggu (>= 2 butir) tanpa BOFU, butir bergaya "lead" atau MOFU TERAKHIR dipromosikan: funnel bofu, CTA wa. Isi lain tidak diubah.
 * Mengembalikan { items, promoted: [id] }.
 */
export function ensureBofu(items, min = 1) {
  if (!Array.isArray(items)) return { items, promoted: [] };
  const out = items.map((x) => (x && typeof x === 'object' ? { ...x } : x)); const promoted = [];
  const weeks = {}; out.forEach((it, i) => { if (it && typeof it === 'object' && it.week) (weeks[it.week] ??= []).push(i); });
  for (const idx of Object.values(weeks)) {
    let have = idx.filter((i) => out[i].funnel === 'bofu').length;
    if (idx.length < 2) continue;
    const pool = [...idx].reverse().filter((i) => out[i].funnel !== 'bofu');
    const order = [...pool.filter((i) => out[i].style === 'lead'), ...pool.filter((i) => out[i].funnel === 'mofu'), ...pool];
    for (const i of order) { if (have >= min) break; out[i].funnel = 'bofu'; out[i].cta = 'wa'; promoted.push(out[i].id); have++; }
  }
  return { items: out, promoted };
}

/**
 * Murni: buang butir yang memakai ulang URL sumber butir sebelumnya (satu berita = satu butir). Daripada seluruh rencana ditolak berulang,
 * butir pertama dipertahankan dan sisanya dicatat di `dropped`. Tidak membuang bila itu membuat draf kosong.
 */
export const sourceKeys = (it) => (Array.isArray(it?.sumber) ? it.sumber : []).flatMap((s) => [s?.url, s?.judul]).map((v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).filter((k) => k.length >= 12);
/** used = { kunci: idButir } riwayat SEMUA sumber yang pernah direncanakan, termasuk butir yang diblokir, ditolak, atau dihapus (21 Nov 2026: aturan setara EdukasiAI). Butir dengan id yang sama tidak dianggap duplikat dirinya. */
export function dedupeSumber(items, used = {}) {
  if (!Array.isArray(items)) return { items, dropped: [] };
  const seen = { ...used }; const keep = []; const dropped = [];
  for (const it of items) {
    const keys = sourceKeys(it);
    if (keys.some((k) => seen[k] && seen[k] !== it?.id)) { dropped.push(it?.id); continue; }
    keys.forEach((k) => { seen[k] = it?.id; }); keep.push(it);
  }
  return keep.length ? { items: keep, dropped } : { items, dropped: [] };
}

export const ANGLE_WINDOW = 6;
/** Sudut (angle) tidak boleh berulang dalam ANGLE_WINDOW butir terakhir, termasuk butir yang diblokir/ditolak/dihapus (owner 21 Nov 2026). history = [{id, angle}] urut waktu. Butir yang sudah ada di history (id sama) tidak dianggap ulang. Butir yang melanggar dibuang. */
export function dedupeAngle(items, history = [], window = ANGLE_WINDOW) {
  if (!Array.isArray(items)) return { items, dropped: [] };
  const recent = [...history]; const known = new Set(history.map((h) => h.id)); const keep = []; const dropped = [];
  for (const it of items) {
    if (!known.has(it?.id) && it?.angle && recent.slice(-window).some((h) => h.angle === it.angle)) { dropped.push(it.id); continue; }
    if (!known.has(it?.id)) { recent.push({ id: it?.id, angle: it?.angle }); known.add(it?.id); }
    keep.push(it);
  }
  return keep.length ? { items: keep, dropped } : { items, dropped: [] };
}

/** Komposisi funnel awal untuk jasa B2B organik. Bisa diubah di divisions/megaclassdigital/config.json. */
export const DEFAULT_RULES = Object.freeze({
  mix: { tofu: 0.5, mofu: 0.35, bofu: 0.15 },
  mixTolerance: 0.15, // selisih mutlak yang masih diterima per tahap (peringatan, bukan galat)
  minBofuPerWeek: 1,
  maxPerWeek: 4, // posting tiap 2 hari = 4 slot per minggu (keputusan owner 6 Nov 2026): lebih dari itu menumpuk
  minPerCell: 3, // konten minimal per nilai variabel sebelum sel boleh dinilai
  minViewsPerCell: 1000,
  killBelow: 0.5, // sel dengan skor < 50% skor terbaik dihentikan
});

const BOFU_CTAS = ['wa', 'web'];
const VARIABLES = ['segment', 'angle', 'format'];

/** Jendela kesegaran sumber berita (jam): sama ketatnya dengan riset EdukasiAI, kode yang menilai, bukan LLM. */
export const SOURCE_WINDOW_HOURS = 168; // 7 hari: edukasi IT terupdate (keputusan owner 17 Nov 2026); EdukasiAI tetap 48 jam

/** Periksa sumber riset butir BARU: wajib ada, tanggal terbit terbaca, tidak di masa depan, maksimal 7 hari, URL http(s) dan tidak ganda. Murni. */
export function checkSumber(items, nowMs = Date.now(), windowHours = SOURCE_WINDOW_HOURS) {
  const errors = []; const seen = new Set();
  for (const it of items ?? []) {
    if (it?.funnel === 'bofu' && !(Array.isArray(it?.sumber) && it.sumber.length)) continue; // BOFU = jualan jasa (CTA wa/web), tidak wajib bersumber berita segar
    if (!Array.isArray(it?.sumber) || !it.sumber.length) { errors.push(`${it?.id ?? '?'}: wajib mengisi "sumber" (1-3 berita/sumber primer dari riset, terbit maksimal ${windowHours} jam lalu)`); continue; }
    for (const s of it.sumber) {
      const t = Date.parse(s?.terbit ?? '');
      if (!/^https?:\/\//i.test(String(s?.url ?? ''))) errors.push(`${it.id}: sumber "${s?.judul ?? '?'}" tanpa URL http(s) yang sah`);
      else if (seen.has(s.url)) errors.push(`${it.id}: URL sumber dipakai dua kali (${s.url}); satu berita = satu butir`);
      seen.add(s?.url);
      if (!Number.isFinite(t)) errors.push(`${it.id}: tanggal terbit sumber tidak terbaca ("${s?.terbit ?? ''}"); tanpa tanggal = buang`);
      else if (t - nowMs > 3600_000) errors.push(`${it.id}: tanggal terbit sumber di masa depan (${s.terbit})`);
      else if (nowMs - t > windowHours * 3600_000) errors.push(`${it.id}: sumber "${s.judul}" terbit ${Math.round((nowMs - t) / 3600_000)} jam lalu (batas ${windowHours} jam); ganti dengan berita yang lebih baru`);
    }
  }
  return errors;
}

/** Validasi rencana. items: array butir (skema megaclass-plan). Mengembalikan { ok, errors[], warnings[], mix, weeks }. */
export function validatePlan(items, rules = DEFAULT_RULES) {
  const errors = []; const warnings = [];
  if (!Array.isArray(items) || items.length === 0) return { ok: false, errors: ['rencana kosong'], warnings, mix: null, weeks: {} };
  const ids = new Set();
  const valid = [];
  for (const it of items) {
    const v = validate('megaclass-plan', it);
    if (!v.ok) { errors.push(`${it?.id ?? '?'}: ${v.errors.map((e) => `${e.path || '/'} ${e.message}`).join('; ')}`); continue; }
    if (ids.has(it.id)) { errors.push(`${it.id}: kode ganda`); continue; }
    ids.add(it.id); valid.push(it);
  }
  { // Satu berita = satu konten: dua butir dengan sumber yang sama (21 Nov 2026: MC-011/013 dan MC-012/014) ditolak kode.
    const seen = new Map();
    for (const it of valid) for (const s of it.sumber ?? []) {
      const key = String(s?.url || s?.judul || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); if (key.length < 12) continue;
      if (seen.has(key) && seen.get(key) !== it.id) errors.push(`${it.id}: sumber sama dengan ${seen.get(key)} ("${String(s.judul ?? s.url).slice(0, 50)}"); satu berita satu konten`); else seen.set(key, it.id);
    }
  }
  for (const it of valid) {
    if (it.funnel === 'bofu' && !BOFU_CTAS.includes(it.cta)) errors.push(`${it.id}: konten BOFU harus punya CTA wa atau web (sekarang "${it.cta}")`);
    if (it.style === 'edukasi' && !it.sistem) errors.push(`${it.id}: gaya edukasi wajib mengisi "sistem" (sistem yang dijelaskan pentingnya, mis. landing page atau CRM)`);
    if (it.format === 'video-faceless' && !it.talent) warnings.push(`${it.id}: video-faceless tanpa "talent" memakai format lama (3D); isi talent cowok/cewek/stickman/mograf untuk format talent-studio`);
    if (!it.masalahAudiens || !it.tren) warnings.push(`${it.id}: isi masalahAudiens dan tren dari riset (atau "belum diriset")`);
    if (it.funnel === 'tofu' && BOFU_CTAS.includes(it.cta)) warnings.push(`${it.id}: TOFU sebaiknya tidak menjual langsung (CTA ${it.cta}); pakai follow/simpan/none`);
    if (it.style === 'lead' && it.funnel !== 'bofu') warnings.push(`${it.id}: gaya "lead" biasanya BOFU`);
  }
  // Slot BOFU per minggu
  const weeks = {};
  for (const it of valid) { (weeks[it.week] ??= { total: 0, tofu: 0, mofu: 0, bofu: 0 }); weeks[it.week].total++; weeks[it.week][it.funnel]++; }
  for (const [w, c] of Object.entries(weeks)) if (c.total > rules.maxPerWeek) errors.push(`${w}: ${c.total} konten melebihi ${rules.maxPerWeek} slot posting per minggu (jeda 2 hari)`);
  for (const [w, c] of Object.entries(weeks)) if (c.bofu < rules.minBofuPerWeek) errors.push(`${w}: butuh minimal ${rules.minBofuPerWeek} konten BOFU (ada ${c.bofu})`);
  // Komposisi keseluruhan
  const n = valid.length || 1;
  const mix = { tofu: 0, mofu: 0, bofu: 0 };
  for (const it of valid) mix[it.funnel] += 1 / n;
  for (const k of Object.keys(rules.mix)) if (Math.abs(mix[k] - rules.mix[k]) > rules.mixTolerance) warnings.push(`komposisi ${k} ${(mix[k] * 100).toFixed(0)}% jauh dari target ${(rules.mix[k] * 100).toFixed(0)}%`);
  // Aturan satu variabel per eksperimen
  const groups = new Map();
  for (const it of valid) if (it.experiment) (groups.get(it.experiment.id) ?? groups.set(it.experiment.id, []).get(it.experiment.id)).push(it);
  for (const [id, g] of groups) {
    const variable = g[0].experiment.variable;
    if (g.some((x) => x.experiment.variable !== variable)) { errors.push(`eksperimen ${id}: variabel uji harus sama di semua butir`); continue; }
    for (const other of VARIABLES.filter((x) => x !== variable)) {
      const vals = new Set(g.map((x) => x[other]));
      if (vals.size > 1) errors.push(`eksperimen ${id}: menguji ${variable} tetapi ${other} ikut berbeda (${[...vals].join(', ')}); ubah SATU variabel saja`);
    }
    const tested = new Set(g.map((x) => x[variable]));
    if (tested.size < 2) errors.push(`eksperimen ${id}: butuh minimal 2 nilai ${variable} untuk dibandingkan`);
    for (const val of tested) { const c = g.filter((x) => x[variable] === val).length; if (c < rules.minPerCell) warnings.push(`eksperimen ${id}: ${variable}=${val} baru ${c} konten (butuh ${rules.minPerCell} untuk dinilai)`); }
  }
  return { ok: errors.length === 0, errors, warnings, mix, weeks };
}

/**
 * Skor satu konten. metrics: { views, likes, comments, saves, shares } (null dihitung 0); leads: jumlah lead (ledger) untuk konten itu.
 * leadsPerK utama (yang kita incar); keterlibatan berbobot jadi penentu seri dan indikator awal saat lead masih 0.
 */
export function scoreContent(metrics = {}, leads = 0) {
  const g = (k) => Number(metrics?.[k]) || 0;
  const views = g('views');
  const weighted = g('likes') + 3 * g('comments') + 4 * g('saves') + 4 * g('shares');
  return { views, leads, leadsPerK: views > 0 ? (leads / views) * 1000 : 0, engagement: weighted / Math.max(views, 100) };
}

/**
 * Nilai satu eksperimen. rows: [{ item, metrics, leads }] (item = butir rencana dengan experiment).
 * Per nilai variabel: n konten, total views, leads, skor. Verdict:
 *  belum-cukup-data (n < minPerCell atau views < minViewsPerCell di sel mana pun), lanjut (terbaik), hentikan (< killBelow x terbaik), uji-lagi (di antaranya).
 * Terbaik = leads per 1000 views tertinggi; bila semua 0 lead, keterlibatan tertinggi.
 */
export function evaluateExperiment(rows, rules = DEFAULT_RULES) {
  if (!rows.length) return { cells: [], decided: false, reason: 'tidak ada data' };
  const variable = rows[0].item.experiment?.variable;
  const by = new Map();
  for (const r of rows) {
    const key = r.item[variable];
    const c = by.get(key) ?? { value: key, n: 0, views: 0, leads: 0, eng: 0 };
    const s = scoreContent(r.metrics, r.leads);
    c.n++; c.views += s.views; c.leads += s.leads; c.eng += s.engagement; by.set(key, c);
  }
  const cells = [...by.values()].map((c) => ({ ...c, leadsPerK: c.views > 0 ? (c.leads / c.views) * 1000 : 0, engagement: c.eng / c.n }));
  const enough = cells.length >= 2 && cells.every((c) => c.n >= rules.minPerCell && c.views >= rules.minViewsPerCell);
  if (!enough) return { variable, cells: cells.map((c) => ({ ...c, verdict: 'belum-cukup-data' })), decided: false, reason: `butuh ≥${rules.minPerCell} konten dan ≥${rules.minViewsPerCell} views per nilai` };
  const anyLeads = cells.some((c) => c.leads > 0);
  const metric = (c) => (anyLeads ? c.leadsPerK : c.engagement);
  const best = Math.max(...cells.map(metric));
  const out = cells.map((c) => {
    const m = metric(c);
    const verdict = m === best && best > 0 ? 'lanjut' : best > 0 && m < best * rules.killBelow ? 'hentikan' : 'uji-lagi';
    return { ...c, verdict };
  });
  return { variable, cells: out, decided: true, basis: anyLeads ? 'leads per 1000 views' : 'keterlibatan (belum ada lead)' };
}
