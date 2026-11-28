// planning.mjs — perencanaan konten Mega Class (KODE MURNI): kapan Manager diminta menyusun rencana, konteks yang ia baca,
// dan penggabungan draf rencana ke rencana resmi (divalidasi plan-core). Manager menyusun; kode yang menerima atau menolak.
import { DEFAULT_RULES, evaluateExperiment, validatePlan, checkSumber, SOURCE_WINDOW_HOURS } from './plan-core.mjs';
import { combinedMetrics, diagnose, latestMetrics } from './metrics.mjs';
import { summarizeLeads } from './leads.mjs';

export const PLANNING = Object.freeze({ minQueued: 2, maxAttempts: 3, timeoutMs: 40 * 60_000, retryAfterBlockMs: 6 * 3_600_000 });

/** Minggu ISO "YYYY-Www" dari tanggal (zona waktu tidak dipakai; ISO 8601). */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear(); const w = Math.ceil(((d - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
export const addWeeks = (date, n) => new Date(date.getTime() + n * 7 * 86400000);
export const idNumber = (id) => Number(String(id).slice(3));
export const nextIds = (items, n) => { const max = items.reduce((m, i) => Math.max(m, idNumber(i.id)), 0); return Array.from({ length: n }, (_, k) => `MC-${String(max + k + 1).padStart(3, '0')}`); };

/** Minggu target rencana berikutnya: minggu berjalan bila belum punya butir, selain itu minggu depan (maks. 2 minggu ke depan terisi). */
export function targetWeek(items, now = new Date(), horizon = 2) {
  const have = new Set(items.map((i) => i.week));
  for (let k = 0; k <= horizon; k++) { const w = isoWeek(addWeeks(now, k)); if (!have.has(w)) return w; }
  return null;
}

/** Perlu meminta rencana baru? Antrean "rencana" menipis dan masih ada minggu kosong. */
export function needsPlanning(items, now = new Date(), min = PLANNING.minQueued, force = false) {
  const queued = items.filter((i) => (i.status ?? 'rencana') === 'rencana').length;
  if (force) { const w = targetWeek(items, now, 8); return { needed: w !== null, week: w, queued, forced: true }; } // perencanaan paksa (owner): minggu kosong terdekat sampai 8 minggu ke depan, abaikan ambang antrean
  const week = targetWeek(items, now);
  return { needed: queued < min && week !== null, week, queued };
}

/** Gabungkan draf ke rencana. Draf tidak boleh memakai id yang sudah ada atau status; seluruh rencana divalidasi ulang. */
export function mergeDraft(existing, draft, rules = DEFAULT_RULES, nowMs = Date.now()) {
  if (!Array.isArray(draft) || !draft.length) return { ok: false, errors: ['draf kosong: tulis {"items":[...]} berisi butir rencana'], warnings: [], items: existing };
  const have = new Set(existing.map((i) => i.id)); const errors = [];
  for (const d of draft) { if (have.has(d?.id)) errors.push(`${d.id}: kode sudah dipakai (pakai kode baru berikutnya)`); if (d && d.status && d.status !== 'rencana') errors.push(`${d.id}: status diatur kode, hapus dari draf`); }
  for (const d of draft) if (d?.format === 'video-faceless' && !d.talent) errors.push(`${d.id}: video-faceless wajib mengisi "talent" (cowok, cewek, stickman, atau mograf; satu video = satu penyaji; pilihan sepenuhnya Manager)`);
  errors.push(...checkSumber(draft, nowMs));
  if (errors.length) return { ok: false, errors, warnings: [], items: existing };
  // Satu konten = tiga platform sekaligus (keputusan owner 13 Nov 2026): kode menetapkan, Manager tidak memilih platform.
  const merged = [...existing, ...draft.map((d) => ({ ...d, platforms: ['instagram', 'tiktok', 'threads'], status: 'rencana' }))];
  // Validasi hanya butir yang masih berstatus 'rencana' (draf baru): konten lama yang sudah tayang/disetujui dibuat sebelum aturan baru dan tidak boleh menahan perencanaan selamanya.
  const draftWeeks = new Set(draft.map((d) => d?.week)); // butir 'rencana' lama dari minggu lain (belum diproduksi, dibuat sebelum aturan baru) tidak boleh memblokir draf minggu ini
  const r = validatePlan(merged.filter((i) => (i.status ?? 'rencana') === 'rencana' && draftWeeks.has(i.week)), rules);
  return { ok: r.ok, errors: r.errors, warnings: r.warnings, items: r.ok ? merged : existing };
}

/** Evaluasi tiap eksperimen (kode, bukan opini). */
export function experimentReport(items, metricRows, leadsByContent = {}, rules = DEFAULT_RULES) {
  const groups = new Map();
  for (const it of items) if (it.experiment) (groups.get(it.experiment.id) ?? groups.set(it.experiment.id, []).get(it.experiment.id)).push(it);
  const out = [];
  for (const [id, its] of groups) {
    const rows = its.map((item) => { const m = combinedMetrics(metricRows, item.id); return m ? { item, metrics: m, leads: leadsByContent[item.id] ?? 0 } : null; }).filter(Boolean);
    out.push({ id, variable: its[0].experiment.variable, items: its.length, measured: rows.length, ...evaluateExperiment(rows, rules) });
  }
  return out;
}

const pct = (x) => `${(x * 100).toFixed(0)}%`;
/** Konteks tertulis untuk Manager. Semua angka dari data; tidak ada interpretasi di sini. */
export function renderManagerContext({ items, metricRows, leads, now = new Date(), config = {} }) {
  const leadSum = summarizeLeads(leads ?? []);
  const diag = diagnose(items, metricRows, leadSum.byContent);
  const exp = experimentReport(items, metricRows, leadSum.byContent);
  const L = [];
  L.push(`Tanggal: ${now.toISOString().slice(0, 10)} (minggu ${isoWeek(now)}).`);
  const stat = {}; for (const i of items) stat[i.status ?? 'rencana'] = (stat[i.status ?? 'rencana'] ?? 0) + 1;
  L.push(`Rencana: ${items.length} butir (${Object.entries(stat).map(([k, v]) => `${k} ${v}`).join(', ') || 'kosong'}).`);
  L.push(`Lead: ${leadSum.total} tercatat, ${leadSum.qualified} berkualitas. Per konten: ${Object.entries(leadSum.byContent).map(([k, v]) => `${k}=${v}`).join(', ') || '-'}. Per segmen: ${Object.entries(leadSum.bySegment).map(([k, v]) => `${k}=${v}`).join(', ') || '-'}.`);
  const mrows = latestMetrics(metricRows);
  if (mrows.length) {
    L.push('Metrik terbaru per konten (views/likes/komentar/share/simpan):');
    for (const r of mrows.slice(-24)) { const it = items.find((x) => x.id === r.content); L.push(`- ${r.content} ${r.platform}${it ? ` [${it.funnel}/${it.segment}/${it.angle}/${it.format}]` : ''}: ${COUNT.map((k) => r.metrics[k] ?? '?').join('/')}`); }
  } else L.push('Metrik: belum ada konten tayang yang terbaca.');
  L.push('Diagnosis kode: ' + (diag.notes.length ? diag.notes.join(' ') : 'tidak ada anomali.') + ` Funnel: ${['tofu', 'mofu', 'bofu'].map((f) => `${f} n=${diag.funnels[f].n} views≈${diag.funnels[f].avgViews} lead=${diag.funnels[f].leads}`).join('; ')}.`);
  if (exp.length) {
    L.push('Eksperimen:');
    for (const e of exp) L.push(`- ${e.id} (variabel ${e.variable}, ${e.measured}/${e.items} terukur): ${e.decided ? e.cells.map((c) => `${c.value}=${c.verdict} (n${c.n}, views${c.views}, lead${c.leads})`).join('; ') + ` [dasar: ${e.basis}]` : e.reason ?? 'belum diputuskan'}`);
  }
  L.push(`Aturan kode: maksimal ${DEFAULT_RULES.maxPerWeek} butir per minggu, minimal ${DEFAULT_RULES.minBofuPerWeek} BOFU per minggu, komposisi awal ${Object.entries(DEFAULT_RULES.mix).map(([k, v]) => `${k} ${pct(v)}`).join('/')}, satu variabel per eksperimen.`);
  if (config?.platforms) L.push(`Platform: ${config.platforms.join(', ')}. SETIAP konten tayang di ketiganya sekaligus (instagram, tiktok, threads); isi platforms dengan ketiganya, kode juga memaksanya. Video faceless berupa MP4 sehingga ikut ke semua platform.`);
  return L.join('\n');
}
const COUNT = ['views', 'likes', 'comments', 'shares', 'saves'];

export function planningDescription({ context, week, ids, files, feedback = null, config = {} }) {
  return [`Susun rencana konten Mega Class untuk minggu ${week}: tepat ${DEFAULT_RULES.maxPerWeek} butir (2 posting per minggu), minimal 1 BOFU. Gunakan kode ${ids.join(', ')} (berurutan).`,
    `Tulis ${files.draft} (UTF-8) berbentuk {"items":[{id, week, platforms, funnel, segment, angle, format, style, talent (cowok|cewek|stickman|mograf, wajib untuk video-faceless), cta, sistem, masalahAudiens, tren, sumber:[{judul,url,terbit}], hypothesis, experiment?}]} sesuai ${files.schema}. Jangan menulis "status". FORMAT KETAT (kode menolak yang melanggar): segment dan angle berupa slug huruf kecil/angka/tanda hubung 2-40 karakter tanpa spasi (contoh segment "umkm-bimbel", angle "biaya-website-tersembunyi"); cta HANYA salah satu dari wa, web, follow, simpan, none; style "edukasi" wajib mengisi sistem (mis. landing page, CRM). Tulis HANYA butir baru dengan kode yang diminta; jangan menyalin atau mengubah butir lama. Satu variabel per eksperimen; hipotesis "kami yakin X menghasilkan Y karena Z".`,
    `RISET DULU dengan pencarian web (baca skill marketing-agresif): tren dan masalah audiens saat ini yang berhubungan dengan layanan Mega Class (landing page, CRM, katalog, toko online, LMS, otomasi follow-up). CARA RISET SAMA SEPERTI EdukasiAI: cari lalu BUKA halaman beritanya, ambil tanggal terbit dari halaman itu sendiri, BUANG yang terbit lebih dari ${SOURCE_WINDOW_HOURS} jam lalu (7 hari) atau tanpa tanggal, utamakan sumber primer, URL salinan persis (jangan menebak), satu berita untuk satu butir, maksimal 8 pencarian. Bedanya hanya TOPIK: pilih berita yang relevan dengan layanan dan audiens Mega Class (bisnis digital, UMKM/B2B, WhatsApp/marketplace/platform, regulasi atau perubahan alat yang memengaruhi lead dan operasional). Tiap butir wajib mengisi "sumber" ([{judul,url,terbit}] 1-3 butir; KODE menolak bila terbit > 48 jam atau URL tidak terbuka), "sistem", "masalahAudiens", dan "tren". Jangan mengarang; bila tidak ada berita segar yang relevan, tulis di "notes" dan serahkan butir yang lebih sedikit. Gaya edukasi menjelaskan PENTINGNYA sistem itu ("Inilah pentingnya ..."). CTA agresif: follow, like, komen.`,
    `CHECKLIST SEBELUM done (penolakan nyata yang pernah memblokir rencana; periksa satu per satu): (1) tiap minggu minimal 1 butir funnel "bofu" dengan cta "wa" atau "web" (BOFU boleh tanpa sumber berita); (2) hypothesis maks 400 karakter, masalahAudiens dan tren maks 200 karakter, sistem maks 40 karakter (ringkas, bukan paragraf); (3) gaya "edukasi" WAJIB mengisi sistem; (4) satu URL berita hanya dipakai satu butir, jangan mengulang URL di butir lain; (5) experiment: hilangkan kuncinya bila tidak ada eksperimen, jangan isi null atau teks; bila ada harus {"id":"slug","variable":"segment|angle|format"}; (6) video-faceless wajib talent cowok atau cewek; (7) JSON valid UTF-8 dan jangan menulis status.`,
    `Berpikir kritis: jika diagnosis menunjukkan penurunan, tulis dugaan penyebab BESERTA bukti dari data di bawah dalam "notes" (string) pada objek akar; jika data kurang, tulis "belum cukup data". Satu perubahan variabel per brief berikutnya.`,
    `\n=== DATA (dari kode) ===\n${context}\n=== AKHIR DATA ===`,
    feedback ? `\n${feedback}` : '', `\nSelesai: panggil done sekali dengan ringkasan, lalu berhenti.`].filter(Boolean).join('\n');
}

export function planningFeedback(errors, attempt) {
  return `Draf ditolak kode (percobaan ${attempt}/${PLANNING.maxAttempts}):\n- ${errors.join('\n- ')}\nTulis ulang berkas draf yang SAMA.`;
}

/**
 * Mesin status perencanaan (murni). pl: { phase: 'idle'|'running'|'blocked', startedMs, attempts, blockedMs }.
 * facts: { nowMs, needed, week, stage: {status, failed, error}|null, draft: {ok, errors}|null }.
 * Aksi: createPlanning {week, feedback?} | savePlan | block {reason}. Manager tidak pernah menyimpan rencana sendiri.
 */
export function decidePlanning(pl, facts) {
  const p = { phase: 'idle', attempts: 0, ...pl }; const actions = [];
  if (p.phase === 'blocked') { if (facts.nowMs - (p.blockedMs ?? 0) >= PLANNING.retryAfterBlockMs) { p.phase = 'idle'; p.attempts = 0; } else return { pl: p, actions }; }
  if (p.phase === 'idle') { if (facts.needed) { p.phase = 'running'; p.startedMs = facts.nowMs; p.attempts = 0; p.issueId = null; actions.push({ type: 'createPlanning', week: facts.week }); } return { pl: p, actions }; }
  const st = facts.stage; const d = facts.draft;
  if (d && ['in_review', 'done', 'blocked'].includes(st?.status ?? 'in_review')) {
    if (d.ok) { p.phase = 'idle'; p.issueId = null; actions.push({ type: 'savePlan' }); return { pl: p, actions }; }
    p.attempts += 1;
    if (p.attempts >= PLANNING.maxAttempts) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: `draf rencana ditolak ${p.attempts}x: ${(d.errors ?? []).join('; ').slice(0, 300)}` }); return { pl: p, actions }; }
    p.issueId = null; p.startedMs = facts.nowMs; actions.push({ type: 'createPlanning', week: facts.week, feedback: planningFeedback(d.errors ?? [], p.attempts) }); return { pl: p, actions };
  }
  if (st?.failed) {
    p.attempts += 1;
    if (p.attempts >= PLANNING.maxAttempts) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: `Manager gagal ${p.attempts}x: ${String(st.error ?? '').slice(0, 200)}` }); return { pl: p, actions }; }
    p.issueId = null; p.startedMs = facts.nowMs; actions.push({ type: 'createPlanning', week: facts.week }); return { pl: p, actions };
  }
  if (facts.nowMs - (p.startedMs ?? facts.nowMs) > PLANNING.timeoutMs && !['in_review', 'done'].includes(st?.status)) { p.phase = 'blocked'; p.blockedMs = facts.nowMs; actions.push({ type: 'block', reason: 'Manager melewati batas waktu perencanaan' }); }
  return { pl: p, actions };
}
