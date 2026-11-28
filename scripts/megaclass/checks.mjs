// checks.mjs — pemeriksaan DETERMINISTIK brief dan desain Mega Class Digital (tanpa LLM, tanpa jaringan).
// Hasil: { ok, errors[], warnings[] }. Galat = tahap harus diulang; peringatan = diteruskan ke QA/owner sebagai catatan.
import { slopBriefErrors, copyTellErrors } from '../slop-check.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../../schemas/validate.mjs';
import { draftStoryboard } from './storyboard-draft.mjs';
import { HEROES } from './poster-hero.mjs';
import { brollTexts } from './talent-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BRAND_DIR = path.join(ROOT, 'divisions', 'megaclassdigital', 'brand');
export const loadTemplates = () => JSON.parse(readFileSync(path.join(BRAND_DIR, 'templates.json'), 'utf8'));
export const loadConfig = () => JSON.parse(readFileSync(path.join(ROOT, 'divisions', 'megaclassdigital', 'config.json'), 'utf8'));

const schemaErrs = (v) => v.errors.map((e) => `${e.path || '/'} ${e.message}`);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => norm(s).split(' ').filter((w) => w.length > 3);

// Pola yang dilarang di teks konten: keyword CTA komentar (O-011), nomor telepon/URL ditulis agent (kode yang memasang), janji berlebihan.
const KEYWORD_CTA = /\b(komen|komentar|comment)\b[^.\n]{0,40}\b(kata|kode|keyword|"[^"]{2,20}"|'[^']{2,20}')/i;
const PHONE = /(?:\+?62|\b0)8[0-9]{1,2}[\s.-]?[0-9]{3,4}[\s.-]?[0-9]{3,5}/;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const OVERPROMISE = /\b(pasti|dijamin|garansi\s*100|100\s*%\s*(?:berhasil|jaminan|dijamin)|tanpa\s*risiko|omzet\s*naik\s*\d+)/i;
export const forbiddenIn = (text) => {
  const out = [];
  if (KEYWORD_CTA.test(text)) out.push('keyword CTA komentar dilarang (O-011)');
  if (PHONE.test(text)) out.push('nomor telepon ditulis agent (kode yang memasang tautan WhatsApp)');
  if (URL_RE.test(text)) out.push('URL ditulis agent (kode yang memasang tautan)');
  if (OVERPROMISE.test(text)) out.push('janji berlebihan ("pasti", "dijamin", dst.)');
  return out;
};

/** Semua teks brief (untuk pemeriksaan pola terlarang dan tumpang tindih). */
export const briefTexts = (b) => [b.hook, ...(b.story ?? []), ...(b.video?.scenes ?? []).flatMap((s) => [s.narration, s.visual]), b.design?.headline, ...(b.design?.points ?? []), b.design?.caption, b.proof?.ref, b.proof?.needsFromOwner].filter(Boolean);

/** Brief ⇄ butir rencana + aturan bukti. */
/**
 * Normalisasi OTOMATIS keluaran Scriptwriter video-faceless oleh KODE (bukan LLM) agar batas format tidak membuat job `blocked` berulang:
 * narasi adegan > 80 karakter dipotong di batas kalimat/klausa/kata terakhir yang muat; studio.broll[].after dijepit ke 1..8.
 * Murni: mengembalikan { brief, changes[] }; tidak mengubah argumen. Hanya format video-faceless.
 */
export function normalizeFacelessBrief(brief, planItem) {
  if (planItem?.format !== 'video-faceless' || !Array.isArray(brief?.video?.scenes)) return { brief, changes: [] };
  const out = JSON.parse(JSON.stringify(brief)); const changes = [];
  out.video.scenes.forEach((s, i) => {
    if (typeof s.narration === 'string' && s.narration.length > 80) {
      const head = s.narration.slice(0, 81); const cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf(', '), head.lastIndexOf('; '));
      let t = cut >= 30 ? head.slice(0, cut + 1) : head.slice(0, head.lastIndexOf(' ') > 30 ? head.lastIndexOf(' ') : 80);
      t = t.replace(/[,;:\s]+$/, '').slice(0, 80); changes.push(`adegan ${i + 1}: narasi ${s.narration.length} -> ${t.length} karakter`); s.narration = t;
    }
    const b = s.studio?.broll; // objek tunggal; after = jumlah kata A-roll sebelum potong ke kartu (skema 1..8)
    if (b && Number.isInteger(b.after) && (b.after > 8 || b.after < 1)) { const v = Math.min(8, Math.max(1, b.after)); changes.push(`adegan ${i + 1} broll.after ${b.after} -> ${v}`); b.after = v; }
  });
  // Generik: string yang melebihi maxLength skema (label kartu B-roll, item, pilihan, mark) dipotong di batas kata. Maks 4 putaran karena satu putaran hanya melaporkan sebagian galat.
  const clip = (t, lim) => { const head = t.slice(0, lim + 1); const sp = head.lastIndexOf(' '); return (sp >= Math.floor(lim / 2) ? head.slice(0, sp) : t.slice(0, lim)).replace(/[,;:\s]+$/, '').slice(0, lim); };
  for (let pass = 0; pass < 4; pass++) {
    const v = validate('megaclass-brief', out); if (v.ok) break; let fixed = 0;
    for (const e of v.errors) {
      const lim = Number((/more than (\d+) characters/.exec(e.message) ?? [])[1]); if (e.keyword !== 'maxLength' || !lim) continue;
      const keys = String(e.path).split('/').filter(Boolean); let parent = out; for (const k of keys.slice(0, -1)) parent = parent?.[k];
      const last = keys[keys.length - 1]; if (parent && typeof parent[last] === 'string' && parent[last].length > lim) { const t = clip(parent[last], lim); changes.push(`${e.path}: ${parent[last].length} -> ${t.length} karakter`); parent[last] = t; fixed++; }
    }
    if (!fixed) break;
  }
  return { brief: out, changes };
}

export function checkBrief(brief, planItem, config = loadConfig()) {
  const errors = []; const warnings = [];
  const v = validate('megaclass-brief', brief);
  if (!v.ok) return { ok: false, errors: schemaErrs(v), warnings };
  if (!planItem) errors.push(`butir rencana ${brief.id} tidak ditemukan`);
  else {
    if (brief.id !== planItem.id) errors.push(`id brief ${brief.id} ≠ id rencana ${planItem.id}`);
    if (brief.cta !== planItem.cta) errors.push(`CTA brief "${brief.cta}" harus sama dengan rencana "${planItem.cta}"`);
  }
  const cases = config.proof?.caseStudies ?? [];
  const p = brief.proof;
  if (p.source === 'studi-kasus') {
    if (!p.ref || !cases.some((c) => norm(p.ref).includes(norm(c)))) errors.push(`proof.ref harus menyebut studi kasus nyata (${cases.join(', ')}); dapat: "${p.ref ?? ''}"`);
  }
  if (p.source === 'proyek-owner' && !p.ref) errors.push('proof.ref wajib untuk sumber proyek-owner');
  if (p.source === 'tidak-ada' && !p.needsFromOwner) warnings.push('bukti belum ada: isi proof.needsFromOwner supaya owner tahu apa yang dibutuhkan');
  const all = briefTexts(brief).join(' \n ');
  if (p.source === 'fiktif-ditandai' && !/fiktif/i.test(all)) errors.push('sumber bukti fiktif-ditandai tetapi kata "fiktif" tidak muncul di narasi/caption');
  if (planItem?.funnel === 'bofu' && p.source === 'tidak-ada') warnings.push('BOFU tanpa bukti: lemah untuk ajakan; minta bukti ke owner');
  for (const t of briefTexts(brief)) for (const f of forbiddenIn(t)) errors.push(`${f}: "${String(t).slice(0, 60)}"`);
  errors.push(...slopBriefErrors(brief)); // anti AI-slop (R-SLOP): frasa mesin, klise pemasaran, tanda pisah berlebihan, ritme monoton
  if (planItem?.format === 'video-faceless') { // video harus mengikuti tren SAAT INI, dengan bukti yang bisa dibuka (R-TREN)
    const t = brief.tren;
    if (!t) errors.push('video wajib punya brief.tren {rujukan, sumber, tanggal}: cari lewat web tren/format yang sedang naik di platform tujuan, jangan menebak');
    else {
      let host = ''; try { const u = new URL(t.sumber); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* url rusak */ }
      if (!host || !host.includes('.') || /(^|.)(example.(com|org|net)|localhost)$/i.test(host)) errors.push('tren.sumber harus URL https halaman nyata (bukan example.com)');
      const ms = Date.parse(t.tanggal + 'T00:00:00Z'); const days = (Date.now() - ms) / 86400000;
      if (!Number.isFinite(days)) errors.push('tren.tanggal bukan tanggal valid');
      else if (days > 45) errors.push(`tren.tanggal ${t.tanggal} sudah ${Math.floor(days)} hari lalu (maks 45): cari tren yang lebih baru`);
      else if (days < -1) errors.push('tren.tanggal di masa depan');
    }
  }
  if (planItem?.format === 'video-faceless' && brief.video?.mode === 'talent-studio') { // R-SOUND-TREN: sound tren dicari Scriptwriter (yang terbukti mampu mencari sumber nyata); kode memverifikasi halaman sumbernya
    // soundTren = SARAN opsional (owner 21 Nov 2026: bila sound tren tidak ketemu tidak masalah; yang wajib ada suara narasi dan efek). Butir tak terverifikasi dibuang kode (pruneSoundTren di orkestrator), tidak pernah menolak brief.
  }
  const talentMode = brief.video?.mode === 'talent-studio';
  if (planItem?.format === 'video-faceless' && planItem.talent) { if (!talentMode) errors.push('butir rencana bertalent ' + planItem.talent + ': brief.video.mode harus "talent-studio"'); else if (brief.video.talent !== planItem.talent) errors.push('brief.video.talent "' + (brief.video.talent ?? '') + '" harus sama dengan rencana "' + planItem.talent + '"'); }
  if (planItem?.format === 'video-faceless' && talentMode) { const sc = loadTemplates().scenes; errors.push(...draftStoryboard(brief, { secondsPerScene: sc.secondsPerScene, totalSeconds: sc.totalSeconds }).errors); for (const [k, st] of (brief.video.scenes ?? []).entries()) for (const t of brollTexts(st.studio?.broll)) for (const f of forbiddenIn(t)) errors.push('adegan ' + (k + 1) + ' kartu: ' + f); }
  else if (planItem?.format === 'video-faceless') { // Scriptwriter = sutradara: adegan ditulis dengan kosakata storyboard; kode mencoba menerjemahkannya ke draf storyboard dan menolak bila ada yang tidak bisa (referensi, posisi, efek, durasi).
    const miss = (brief.video.scenes ?? []).map((s, k) => (s.adegan ? null : k + 1)).filter(Boolean);
    if (miss.length) errors.push('video.scenes[].adegan wajib di setiap adegan video (set, konteks, aktor, benda, efek): kurang di adegan ' + miss.join(', '));
    else { const sc = loadTemplates().scenes; errors.push(...draftStoryboard(brief, { secondsPerScene: sc.secondsPerScene, totalSeconds: sc.totalSeconds }).errors); }
  }
  // Narasi adegan video dibacakan sekaligus jadi caption (maks 80 karakter di storyboard): tolak di tahap Scriptwriter, bukan di Video Editor.
  if (planItem?.format === 'video-faceless') (brief.video.scenes ?? []).forEach((s, i) => { const n = String(s.narration ?? '').length; if (n > 80) errors.push(`video.scenes[${i}].narration ${n} > 80 karakter (jadi caption; pecah jadi adegan lain atau ringkas)`); });
  { // Angka karangan: persentase/nominal hanya boleh bila tertulis di sumber berita butir ini (QA menangkap "35%" tanpa bukti di MC-005).
    const all = [brief.hook, ...(brief.story ?? []), ...(brief.video?.scenes ?? []).map((s) => s.narration), brief.design?.headline, ...(brief.design?.points ?? []), brief.design?.caption].filter(Boolean).join(' ');
    const srcText = (planItem?.sumber ?? []).map((s) => (s.judul ?? '') + ' ' + (s.ringkasan ?? '')).join(' ');
    const nums = [...new Set([...all.matchAll(/\d+(?:[.,]\d+)?\s*(?:%|persen)|Rp\.?\s*\d[\d.,]*/gi)].map((m) => m[0].replace(/\s+/g, '').toLowerCase()))];
    const bad = nums.filter((n) => !srcText.replace(/\s+/g, '').toLowerCase().includes(n));
    if (bad.length) errors.push('angka tanpa sumber (' + bad.join(', ') + '): persentase/nominal hanya boleh bila tertulis di sumber berita butir ini; ganti dengan kalimat tanpa angka');
  }
  if (planItem?.format === 'video-faceless' && planItem?.sumber?.length) {
    const said = (brief.video.scenes ?? []).map((s) => s.narration).join(' ') + ' ' + (brief.hook ?? '');
    if (!/(menurut|berdasarkan|dilaporkan|diumumkan|kata)\s/i.test(said)) errors.push('butir punya sumber berita segar: sebut sumbernya di narasi atau hook (mis. "menurut <nama sumber>")');
  }
  if (planItem?.funnel === 'tofu' && ['wa', 'web'].includes(planItem?.cta)) errors.push('TOFU tidak boleh CTA wa/web (jual langsung)');
  if (planItem?.style === 'edukasi') {
    if (!brief.fokusSistem?.trim()) errors.push('gaya edukasi: isi fokusSistem (sistem yang dijelaskan pentingnya, mis. landing page atau CRM)');
    if (!/inilah\s+pentingnya/i.test([brief.hook, ...(brief.story ?? []), ...(brief.video.scenes ?? []).map((s) => s.narration)].join(' '))) errors.push('gaya edukasi: wajib kalimat jembatan masalah ke sistem ("Inilah pentingnya <sistem>", atau padanan: "Karena itu...", "Makanya...", "Itulah kenapa...") di hook, story, atau narasi');
    else if (brief.fokusSistem && !norm([brief.hook, ...(brief.story ?? []), ...(brief.video.scenes ?? []).map((s) => s.narration)].join(' ')).includes(norm(brief.fokusSistem))) errors.push('gaya edukasi: nama sistem (fokusSistem) harus disebut di narasi');
  }
  { const eng = planItem?.format === 'video-faceless' ? (brief.video.scenes ?? []).at(-1)?.narration : brief.design?.caption; const why = planItem?.format === 'video-faceless' ? 'narasi adegan terakhir' : 'design.caption';
    if (eng != null) { for (const [re, w] of [[/follow/i, 'follow'], [/like|suka/i, 'like'], [/komen/i, 'komen']]) if (!re.test(eng)) errors.push('CTA agresif: ' + why + ' wajib memuat "' + w + '" (follow, like, dan komen)'); if (!/\?/.test(eng)) errors.push('CTA agresif: ' + why + ' wajib berisi PERTANYAAN pemancing komen (bukan keyword; O-011)'); } }
  const secs = (brief.video.scenes ?? []).reduce((a, s) => a + (s.seconds ?? 5), 0);
  if (secs < 20 || secs > 60) warnings.push(`durasi video ±${secs} dtk (target 30-45)`);
  if (!talentMode && /(wajah|presenter|host|talent|orang\s+berbicara)/i.test((brief.video.scenes ?? []).map((s) => s.visual).join(' '))) warnings.push('visual menyebut wajah/presenter; format ini faceless');
  return { ok: errors.length === 0, errors, warnings };
}

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
export const contrast = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };

/** Desain ⇄ templates.json + brief. */
const GENERIC_COPY = /(tingkatkan bisnis (anda|kamu)|solusi terbaik|all[- ]in[- ]one|revolusi|unlock|selamat datang di|era digital ini|dunia digital|tanpa ribet|naik signifikan|meningkat signifikan|signifikan)/i;
/** Copy generik ala AI (skill anti-slop-design nomor 9). Mengembalikan frasa yang ditemukan atau null. */
export function genericCopyIn(text) { const m = String(text ?? '').match(GENERIC_COPY); return m ? m[0] : null; }
const VAGUE_OFFER = /(caranya|selengkapnya|lebih lanjut|klik di sini|di sini|di situs kami|cek sekarang|pelajari)\s*$/i;
const tokens = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean);
const contentWords = (t) => new Set((String(t ?? '').toLowerCase().match(/[a-z]{5,}/g) ?? []));
/** Poster = iklan komersial, bukan slide teks: headline bertolak dari hook brief (masalah/hasil konkret, bukan label topik), teks sedikit, ajakan konkret. */
export function posterCopyErrors(slots, brief) {
  const e = [];
  if (tokens(slots.title).length > 8) e.push(`poster: judul ${tokens(slots.title).length} kata (maks 8); satu gagasan yang menghentikan jempol`);
  if (tokens(slots.body).length > 16) e.push(`poster: body ${tokens(slots.body).length} kata (maks 16); satu kalimat pendek dengan nama kasus atau hasil dari brief`);
  if ((slots.items ?? []).length > 2) e.push('poster: maksimal 2 butir manfaat (poster iklan, bukan daftar)');
  if (slots.offer && VAGUE_OFFER.test(slots.offer)) e.push(`poster: ajakan "${slots.offer}" kabur; pakai kata kerja + objek konkret (mis. "Chat WA: audit gratis")`);
  if (slots.badge && /^studi kasus$/i.test(String(slots.badge).trim())) e.push('poster: stiker "Studi Kasus" kosong tanpa nama kasus; pakai nama klien/hasil atau stiker lain (GRATIS, BARU)');
  if (brief?.hook) {
    const hook = contentWords(brief.hook); const t = [...contentWords(slots.title)];
    if (t.length && !t.some((w) => hook.has(w))) e.push(`poster: judul tidak bertolak dari hook brief; ambil inti masalah/hasil di hook, jangan label topik umum. Judul wajib memuat minimal satu kata ini: ${[...hook].slice(0, 8).join(', ')}`);
  }
  return e;
}

export function checkDesign(design, brief, planItem, tpl = loadTemplates()) {
  const errors = []; const warnings = [];
  const v = validate('megaclass-design', design);
  if (!v.ok) return { ok: false, errors: schemaErrs(v), warnings };
  if (design.id !== brief.id) errors.push(`id desain ${design.id} ≠ id brief ${brief.id}`);
  if (planItem && design.format !== planItem.format) errors.push(`format desain "${design.format}" harus sama dengan rencana "${planItem.format}"`);
  const [min, max] = tpl.slides[design.format] ?? [1, 1];
  if (design.slides.length < min || design.slides.length > max) errors.push(`${design.format} butuh ${min}-${max} slide (ada ${design.slides.length})`);
  const pal = tpl.colorVariants[design.colorVariant];
  for (const [a, b, label] of [[pal.text, pal.bg, 'teks/latar'], [pal.muted, pal.bg, 'teks redup/latar'], [pal.accent, pal.bg, 'aksen/latar']]) {
    const c = contrast(a, b); if (c < tpl.minContrast) errors.push(`kontras ${label} ${c.toFixed(1)} < ${tpl.minContrast} pada colorVariant ${design.colorVariant}`);
  }
  const briefAll = norm(briefTexts(brief).join(' '));
  const briefWords = new Set(words(briefAll));
  let total = 0;
  design.slides.forEach((s, i) => {
    const n = i + 1; const def = tpl.templates[s.template];
    if (!def) { errors.push(`slide ${n}: template "${s.template}" tidak ada`); return; }
    for (const k of Object.keys(s.slots)) if (!def.slots[k]) errors.push(`slide ${n}: slot "${k}" tidak ada di template ${s.template}`);
    for (const [k, d] of Object.entries(def.slots)) {
      const val = s.slots[k];
      if (d.required && (val == null || (Array.isArray(val) ? val.length === 0 : !String(val).trim()))) { errors.push(`slide ${n}: slot wajib "${k}" kosong`); continue; }
      if (val == null) continue;
      if (k === 'items') {
        if (!Array.isArray(val)) { errors.push(`slide ${n}: items harus array`); continue; }
        if (val.length < (d.minItems ?? 0) || val.length > d.maxItems) errors.push(`slide ${n}: items ${val.length} di luar ${d.minItems}-${d.maxItems}`);
        val.forEach((it, j) => { if (String(it).length > d.maxChars) errors.push(`slide ${n}: items[${j}] ${String(it).length} > ${d.maxChars} karakter`); });
      } else if (typeof val !== 'string') errors.push(`slide ${n}: slot "${k}" harus teks`);
      else if (val.length > d.maxChars) errors.push(`slide ${n}: "${k}" ${val.length} > ${d.maxChars} karakter (tidak dipotong diam-diam; ringkas)`);
    }
    if (s.template === 'poster') {
      if (design.format !== 'single-design') errors.push(`slide ${n}: template "poster" hanya untuk single-design`);
      if (s.slots.layout && !['burst', 'diagonal', 'spotlight', 'putih'].includes(s.slots.layout)) errors.push(`slide ${n}: layout poster harus putih|burst|diagonal|spotlight (dapat "${s.slots.layout}")`);
      if (!s.slots.badge && !s.slots.offer) warnings.push(`slide ${n}: poster tanpa badge atau offer terasa datar; tambahkan stiker atau pita penawaran`);
      if (s.slots.hero && !HEROES.includes(s.slots.hero)) errors.push(`slide ${n}: hero poster harus ${HEROES.join('|')} (dapat "${s.slots.hero}")`);
      for (const e of posterCopyErrors(s.slots, brief)) errors.push(`slide ${n}: ${e}`);
    }
    const text = [...Object.values(s.slots).flat()].map(String).join(' ');
    { const g = genericCopyIn(text); if (g) errors.push(`slide ${n}: copy generik "${g}" (anti-slop); ganti dengan masalah/hasil spesifik dari brief`); }
    errors.push(...copyTellErrors(`slide ${n}`, text));
    if (s.template === 'proof' && /fiktif|contoh|ilustrasi|pengalaman proyek/i.test(String(s.slots.source ?? ''))) errors.push(`slide ${n}: sumber bukti "${s.slots.source}" bukan sumber nyata; pakai nama klien/studi kasus yang ada di brief atau jangan buat slide bukti`);
    for (const f of forbiddenIn(text)) errors.push(`slide ${n}: ${f}`);
    for (const e of s.emphasis ?? []) if (!text.includes(e)) errors.push(`slide ${n}: kata penekanan "${e}" tidak ada di teks slide`);
    if (s.icon && !tpl.icons.includes(s.icon)) errors.push(`slide ${n}: ikon "${s.icon}" tidak ada di set lokal`);
    // Teks di luar brief: peringatan bila hampir tidak ada kata yang berasal dari brief (Designer tidak boleh menambah isi).
    const ws = words(text);
    if (ws.length >= 4) { const hit = ws.filter((w) => briefWords.has(w)).length / ws.length; if (hit < 0.4) warnings.push(`slide ${n}: hanya ${(hit * 100).toFixed(0)}% kata berasal dari brief (teks tambahan?)`); }
    if (design.format === 'video-faceless') {
      const sec = s.seconds; const [a, b] = tpl.video.secondsPerSlide;
      if (sec == null) errors.push(`slide ${n}: video wajib punya "seconds"`); else { if (sec < a || sec > b) errors.push(`slide ${n}: seconds ${sec} di luar ${a}-${b}`); total += sec; }
    }
  });
  { // janji angka di judul ("7 Kesalahan") harus ditepati: butir yang benar-benar disajikan >= angka
    const promise = String(design.slides[0]?.slots?.title ?? '').match(/(\d{1,2})\s+(kesalahan|langkah|cara|tips?|tahap|alasan|tanda|mitos)/i);
    if (promise) {
      const n0 = Number(promise[1]);
      const delivered = design.slides.reduce((c, sl) => c + (['list', 'steps'].includes(sl.template) ? (sl.slots.items ?? []).length : 0) + (/^(masalah|kesalahan|langkah|cara|tip|tahap|alasan|tanda|mitos)\s*\d/i.test(String(sl.slots?.title ?? '')) ? 1 : 0), 0);
      if (delivered < n0) errors.push(`judul menjanjikan ${n0} ${promise[2]} tetapi hanya ${delivered} yang disajikan; ubah angka di judul atau sajikan semuanya`);
    }
  }
  if (design.format === 'single-design' && design.slides[0] && design.slides[0].template !== 'poster') errors.push('single-design wajib memakai template "poster" (poster promosi heboh; kode merender)');
  if (design.slides[0] && design.format !== 'single-design' && design.slides[0].template !== 'hook') errors.push('slide pertama harus template "hook"');
  const last = design.slides[design.slides.length - 1];
  if (planItem && ['wa', 'web'].includes(planItem.cta) && design.format !== 'single-design' && last?.template !== 'cta') errors.push(`CTA ${planItem.cta}: slide terakhir harus template "cta"`);
  if (design.format === 'video-faceless') { const [a, b] = tpl.video.totalSeconds; if (total < a || total > b) errors.push(`durasi video ${total} dtk di luar ${a}-${b}`); }
  if (brief.proof?.source === 'fiktif-ditandai' && !/fiktif/i.test(design.slides.map((s) => Object.values(s.slots).flat().join(' ')).join(' '))) warnings.push('bukti fiktif: tidak ada penanda "fiktif" di slide');
  return { ok: errors.length === 0, errors, warnings };
}

export const DESIGN_ASPECTS = ['terbaca', 'brand', 'konsisten'];
export const QA_RETURN = ['scriptwriter', 'designer'];

/** Gerbang qa-result.json (Mega): passed boolean; lolos butuh llmReview + designReview eksplisit; menolak butuh returnTo. */
export function checkMegaQa(data) {
  if (!data || typeof data !== 'object' || typeof data.passed !== 'boolean') return { ok: false, errors: ['qa-result.json harus objek dengan "passed": true/false dan "notes": [..]'] };
  const lr = data.llmReview; const dr = data.designReview;
  if (data.passed) {
    if (!(lr && typeof lr.textOk === 'boolean' && typeof lr.designOk === 'boolean')) return { ok: false, errors: ['passed=true wajib memuat "llmReview": {"textOk": bool, "designOk": bool}'] };
    if (!(dr && DESIGN_ASPECTS.every((k) => typeof dr[k] === 'boolean'))) return { ok: false, errors: [`passed=true wajib memuat "designReview": {${DESIGN_ASPECTS.map((k) => `"${k}": bool`).join(', ')}}`] };
    if (!lr.textOk || !lr.designOk || DESIGN_ASPECTS.some((k) => dr[k] === false)) return { ok: false, errors: ['passed=true bertentangan dengan llmReview/designReview (ada false); tulis passed=false dan returnTo'] };
    return { ok: true, errors: [] };
  }
  const notes = (Array.isArray(data.notes) ? data.notes : [data.notes ?? 'tanpa catatan']).map((n) => (typeof n === 'string' ? n : JSON.stringify(n)));
  const errors = [`QA menolak: ${notes.join('; ').slice(0, 300)}`];
  const want = [].concat(data.returnTo ?? []).map((x) => String(x).toLowerCase());
  let to = QA_RETURN.filter((s) => want.includes(s));
  if (!to.length && lr?.textOk === false) to = ['scriptwriter'];
  if (!to.length && (lr?.designOk === false || (dr && DESIGN_ASPECTS.some((k) => dr[k] === false)))) to = ['designer'];
  if (!to.length) return { ok: false, fatal: true, errors };
  return { ok: false, qaReturn: { to: to[0], notes }, errors };
}
