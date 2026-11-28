import { validateEmailDraftEn } from './email-en.mjs';
import { FILLERS, fixPunctuation, BOT_RE, JUDGE_RE, OBSERVATION_RE, FLATTERY_RE, JARGON_RE } from './humanize.mjs';
// email-core.mjs — logika MURNI pengiriman email cold (dites). Tidak mengirim apa pun.
// Prinsip: batas harian naik bertahap (pemanasan), waktu kirim diacak tiap hari, dan batas TURUN otomatis bila ada tanda diblokir/ditahan (adaptif).
// Pengaturan owner dari admin (outreach-settings.json) hanya boleh menurunkan batas atau mematikan, tidak pernah menaikkan di atas tangga pemanasan.
export const EMAIL_CFG = Object.freeze({
  tz: 420,
  window: { start: '09:00', end: '16:30' },
  // Jam emas per pasar (WIB, UTC+7). Penerima paling responsif sekitar 09:00-11:30 jam setempat, Selasa-Kamis. ID: jam kerja; EU: 09:00-11:30 CET = 15:00-17:30 WIB; US Timur: 09:00-11:30 EST = 21:00-23:30 WIB.
  // share = bagian kuota harian (keputusan owner 20 Nov: separuh Indonesia, separuh luar negeri). Kuota pasar tanpa antrean tidak dipindah ke pasar lain di luar jendelanya.
  phases: [
    { market: 'id', start: '09:00', end: '16:30', share: 0.65 },
    { market: 'eu', start: '15:00', end: '17:30', share: 0.25 },
    { market: 'us', start: '21:00', end: '23:30', share: 0.1 },
  ],
  minGapMinutes: 15,
  gapJitterMinutes: 12,
  ramp: [{ fromDay: 0, max: 5 }, { fromDay: 3, max: 8 }, { fromDay: 7, max: 12 }, { fromDay: 10, max: 18 }, { fromDay: 14, max: 24 }, { fromDay: 21, max: 30 }],
  // Kesehatan: tiap kejadian buruk memotong batas; hari bersih memulihkan bertahap. Berhenti total 24 jam saat diblokir jelas.
  throttleFactor: 0.5, blockPauseHours: 24, maxBadStreakBeforePause: 3,
});
const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const local = (ms, off) => new Date(ms + off * 60000);
export const dayOf = (ms, off = EMAIL_CFG.tz) => local(ms, off).toISOString().slice(0, 10);
const minOf = (ms, off) => { const d = local(ms, off); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

/** Batas menurut umur kampanye (hari 0 = startDate 'YYYY-MM-DD'). Tanpa startDate: 0. */
export function rampCap(startDate, nowMs, cfg = EMAIL_CFG) {
  if (!startDate) return 0; const age = Math.floor((Date.parse(dayOf(nowMs, cfg.tz)) - Date.parse(startDate)) / 86400000);
  if (!Number.isFinite(age) || age < 0) return 0;
  return [...cfg.ramp].filter((r) => age >= r.fromDay).sort((a, b) => b.fromDay - a.fromDay)[0]?.max ?? 0;
}

/**
 * Keadaan kesehatan: state = { cutFactor (0..1, default 1), badStreak, pausedUntilMs }.
 * Peristiwa hasil kirim: 'ok' | 'throttle' (429/ditahan) | 'block' (diblokir/ditolak karena reputasi/akun) | 'bounce' (alamat tidak ada).
 * 'bounce' tidak menghukum batas (alamat salah bukan salah reputasi) kecuali beruntun banyak; 'block' menjeda 24 jam dan memotong batas.
 */
export function applyOutcome(state = {}, outcome, nowMs, cfg = EMAIL_CFG) {
  const s = { cutFactor: 1, badStreak: 0, pausedUntilMs: 0, ...state };
  if (outcome === 'ok') { s.badStreak = 0; s.cutFactor = Math.min(1, +(s.cutFactor + 0.1).toFixed(2)); return s; }
  if (outcome === 'bounce') { s.badStreak += 1; if (s.badStreak >= 5) { s.cutFactor = Math.max(0.2, +(s.cutFactor * cfg.throttleFactor).toFixed(2)); s.badStreak = 0; } return s; }
  s.badStreak += 1; s.cutFactor = Math.max(0.2, +(s.cutFactor * cfg.throttleFactor).toFixed(2));
  if (outcome === 'block' || s.badStreak >= cfg.maxBadStreakBeforePause) s.pausedUntilMs = nowMs + cfg.blockPauseHours * 3600e3;
  return s;
}

/** Batas efektif hari ini (bilangan bulat, minimal 1 bila tangga >0 dan tidak dijeda). */
export function effectiveCap({ startDate, nowMs, settings, state = {}, cfg = EMAIL_CFG }) {
  const base = rampCap(startDate, nowMs, cfg); if (!base) return 0;
  const owner = Number.isFinite(settings?.email_maks_per_hari) ? settings.email_maks_per_hari : base;
  return Math.max(0, Math.min(base, owner) === 0 ? 0 : Math.max(1, Math.floor(Math.min(base, owner) * (state.cutFactor ?? 1))));
}

/** Jadwal kirim hari ini: n waktu acak (ms) dalam jendela, berjarak minimal minGap. Acak tiap hari (rng disuntik agar dites). */
export function planSlots({ nowMs, n, cfg = EMAIL_CFG, rng = Math.random }) {
  if (n <= 0) return [];
  const day0 = Date.parse(dayOf(nowMs, cfg.tz) + 'T00:00:00Z') - cfg.tz * 60000;
  const a = hm(cfg.window.start); const b = hm(cfg.window.end); const need = (n - 1) * cfg.minGapMinutes; const span = Math.max(0, b - a - need);
  const offs = Array.from({ length: n }, () => rng() * span).sort((x, y) => x - y); // acak lalu geser agar jarak minimal terjaga
  return offs.map((o, i) => day0 + (a + Math.floor(o) + i * cfg.minGapMinutes) * 60000);
}

/** Pasar yang jendelanya terbuka sekarang (bisa lebih dari satu saat tumpang tindih). Tidak ada kirim di Sabtu/Minggu waktu penerima: ID memakai WIB, EU/US memakai hari setempat (UTC+1 / UTC-5). */
const MARKET_TZ = { id: 420, eu: 60, us: -300 };
export function openMarkets(nowMs, cfg = EMAIL_CFG) {
  const m = minOf(nowMs, cfg.tz);
  return (cfg.phases ?? [{ market: 'id', ...cfg.window }]).filter((p) => {
    const dow = local(nowMs, MARKET_TZ[p.market] ?? cfg.tz).getUTCDay();
    return m >= hm(p.start) && m < hm(p.end) && dow !== 0; // Minggu penerima libur; Sabtu tetap dibuka (owner 20 Nov: agresif)
  }).map((p) => p.market);
}
/** Jadwal harian per pasar: { t, market }[] terurut. Kuota dibagi menurut share (sisa pembulatan ke ID), tiap pasar diacak dalam jendelanya sendiri. */
export function planDaySlots({ nowMs, n, cfg = EMAIL_CFG, rng = Math.random }) {
  if (n <= 0) return [];
  const phases = cfg.phases ?? [{ market: 'id', ...cfg.window, share: 1 }]; const day0 = Date.parse(dayOf(nowMs, cfg.tz) + 'T00:00:00Z') - cfg.tz * 60000;
  const capOf = (p) => Math.floor((hm(p.end) - hm(p.start)) / cfg.minGapMinutes) + 1; // slot maksimal yang muat di jendela pasar itu
  const counts = phases.map((p) => Math.min(Math.floor(n * p.share), capOf(p))); let rest = n - counts.reduce((a, b) => a + b, 0);
  for (let i = 0; rest > 0 && i < phases.length; i++) { const add = Math.min(rest, capOf(phases[i]) - counts[i]); counts[i] += add; rest -= add; }
  const out = [];
  phases.forEach((p, i) => { const k = counts[i]; if (k <= 0) return; const sub = planSlots({ nowMs, n: k, cfg: { ...cfg, window: { start: p.start, end: p.end } }, rng }); sub.forEach((t) => out.push({ t, market: p.market })); });
  return out.sort((a, b) => a.t - b.t);
}

/** Boleh kirim sekarang? ctx: { nowMs, startDate, settings, state, sentToday, lastSentAtMs, slots }. */
export function canSendEmailNow(ctx, cfg = EMAIL_CFG) {
  const { nowMs, startDate, settings, state = {}, sentToday = 0, lastSentAtMs = null, slots = [] } = ctx;
  if (!settings || settings.email_aktif !== true) return { allow: false, code: 'dimatikan-admin', reason: 'pengiriman email dimatikan di pengaturan admin' };
  if (!settings.email_pengirim) return { allow: false, code: 'tanpa-pengirim', reason: 'alamat email pengirim belum diisi' };
  if (!startDate) return { allow: false, code: 'belum-login', reason: 'login Outlook (OAuth) belum dilakukan' };
  if ((state.pausedUntilMs ?? 0) > nowMs) return { allow: false, code: 'dijeda', reason: 'dijeda otomatis karena tanda diblokir/ditahan' };
  const cap = effectiveCap({ startDate, nowMs, settings, state, cfg });
  if (sentToday >= cap) return { allow: false, code: 'batas-harian', reason: `batas harian ${cap} tercapai` };
  if (openMarkets(nowMs, cfg).length === 0) return { allow: false, code: 'luar-jam', reason: 'di luar semua jendela jam emas (ID 09:00-16:30, EU 15:00-17:30, US 21:00-23:30 WIB) atau akhir pekan penerima' };
  if (lastSentAtMs && nowMs - lastSentAtMs < cfg.minGapMinutes * 60000) return { allow: false, code: 'jeda', reason: 'jeda antar email belum lewat' };
  const due = slots.filter((t) => t <= nowMs).length; // slot acak hari ini yang sudah lewat
  if (sentToday >= due) return { allow: false, code: 'belum-giliran', reason: 'belum waktu slot acak berikutnya' };
  return { allow: true, code: 'boleh', reason: 'boleh kirim' };
}

const SPAM = /\b(gratis!{0,3}|100% ?(?:aman|garansi)|dijamin|klik di sini|act now|bonus|diskon besar|buruan|segera!|promo)\b/i;
export const BRAND = 'Mega Class Digital';
/** Klaim yang tidak bisa dibuktikan dari pengamatan satu situs (jumlah/kebiasaan umum, janji integrasi, waktu kunjungan karangan). Audit 20 Nov 2026. */
export const OVERCLAIM_ID = /\b(banyak (pembeli|pelanggan|customer|pasien|calon)|sebagian besar|rata-rata|\d+ ?%|terintegrasi dengan sistem|tadi (pagi|siang|malam)|kemarin|batal karena|jadi batal|kehilangan (pelanggan|penjualan|customer|omzet|lead|calon)|pergi ke kompetitor|berapa banyak sih)\b/i;
/** Satu alamat per domain bisnis (surel gratis dikecualikan): mengirim ke banyak staf satu organisasi terbaca spam. */
export const FREE_MAIL = /^(gmail|yahoo|ymail|outlook|hotmail|live|icloud|proton|protonmail|aol|msn)\./i;
export const domainOf = (email) => String(email).split('@')[1]?.toLowerCase() ?? '';
/** Perbaikan mekanis anti AI-slop untuk teks email (tanda baca khas AI, emoji, kutip lengkung). Dipanggil sebelum validasi. */
export function cleanEmailText(s) {
  return fixPunctuation(String(s ?? '')).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '.').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^[ \t]*[-*•]\s+/gm, '').replace(/ {2,}/g, ' ').trim();
}
/**
 * Murni: validasi draf email. tahap 1 = email pertama, tahap 2 = tindak lanjut. Mengembalikan { ok, alasan }.
 * Tanpa baris "balas STOP" (keputusan owner 18 Nov: terlihat seperti AI); gantinya: tindak lanjut hanya bila belum ada balasan/WhatsApp.
 */
export function validateEmailDraft(d, { suppression = [], existing = [], tahap = 1 } = {}) {
  if (d?.market && d.market !== 'id') return validateEmailDraftEn(d, { suppression, existing, tahap });
  const to = String(d?.to ?? '').trim().toLowerCase(); const subject = String(d?.subject ?? '').trim(); const body = String(d?.body ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return { ok: false, alasan: 'alamat tujuan tidak valid' };
  if (suppression.includes(to)) return { ok: false, alasan: 'ada di daftar tolak' };
  if (tahap === 1 && existing.includes(to)) return { ok: false, alasan: 'sudah pernah dihubungi' };
  if (subject.length < 6 || subject.length > 45) return { ok: false, alasan: 'subjek harus 6-45 karakter (pendek seperti email biasa)' };
  if (/mega class digital/i.test(subject)) return { ok: false, alasan: 'subjek tidak boleh memuat nama perusahaan pengirim (terbaca iklan)' };
  if (/\?/.test(subject)) return { ok: false, alasan: 'subjek bukan pertanyaan (terbaca iklan)' };
  const [lo, hi] = tahap === 2 ? [150, 600] : [280, 800];
  if (body.length < lo || body.length > hi) return { ok: false, alasan: `isi harus ${lo}-${hi} karakter` };
  if (/https?:\/\//i.test(body)) return { ok: false, alasan: 'isi tidak boleh memuat tautan (tautan hanya di tanda tangan yang ditambah kode)' };
  if (SPAM.test(subject + ' ' + body)) return { ok: false, alasan: 'memuat kata pemicu spam' };
  if (/^(re|fwd?):/i.test(subject)) return { ok: false, alasan: 'subjek tidak boleh berpura-pura balasan' };
  if (/[—–…“”‘’!]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(subject + ' ' + body)) return { ok: false, alasan: 'tanda baca khas AI (tanda seru, em dash, elipsis, kutip lengkung, emoji)' };
  const low = (subject + ' ' + body).toLowerCase(); const filler = FILLERS.find((f) => low.includes(f)); if (filler) return { ok: false, alasan: `kata pengisi khas AI: "${filler}"` };
  if (!/mega class digital/i.test(body)) return { ok: false, alasan: 'isi wajib menyebut Mega Class Digital' };
  if (!/(website|situs|landing page|booking|sistem|aplikasi|seo|toko online|pemesanan)/i.test(body)) return { ok: false, alasan: 'isi wajib menyebut apa yang ditawarkan (website, booking, sistem, SEO, dst)' };
  if (BOT_RE.test(body)) return { ok: false, alasan: 'nada chatbot ("mau saya bantu", "apakah tertarik", "semoga email ini", "salam kenal")' };
  if (!/^selamat (pagi|siang|sore) bapak\/ibu/i.test(body)) return { ok: false, alasan: 'mulai dengan salam "Selamat siang Bapak/Ibu"' };
  if (!/terima kasih/i.test(body)) return { ok: false, alasan: 'tutup dengan "Terima kasih"' };
  if (!/(kalau|jika|bila) berkenan[^.?]*\?/i.test(body)) return { ok: false, alasan: 'pertanyaan harus minta izin: "Kalau berkenan, boleh saya kirimkan contoh ...?"' };
  if (!/tidak (apa-apa|masalah)/i.test(body)) return { ok: false, alasan: 'beri ruang menolak: "Jika belum diperlukan, tidak apa-apa."' };
  if (tahap === 1) {
    if (!/perkenalkan,? saya farrel/i.test(body)) return { ok: false, alasan: 'wajib "perkenalkan, saya Farrel dari Mega Class Digital"' };
    if (!/mohon maaf mengganggu/i.test(body)) return { ok: false, alasan: 'wajib "Mohon maaf mengganggu waktunya"' };
    const seen = body.match(OBSERVATION_RE)?.[0]; if (!seen) return { ok: false, alasan: 'pengamatan ditulis sebagai "Saya sempat membuka ... dan melihat ..."' };
    if (JUDGE_RE.test(seen)) return { ok: false, alasan: 'pengamatan harus netral, tanpa menilai kekurangan (masih, belum, hanya, tidak bisa, manual)' };
  }
  if (FLATTERY_RE.test(body)) return { ok: false, alasan: 'jangan membuka dengan pujian (terbaca templat)' };
  if (OVERCLAIM_ID.test(body)) return { ok: false, alasan: 'klaim yang tidak bisa dibuktikan (banyak pembeli, persen, "terintegrasi dengan sistem", "tadi pagi", "batal karena"): tulis hanya yang terlihat di situs mereka' };
  if (JARGON_RE.test(body)) return { ok: false, alasan: 'jargon pemasaran (conversion, online presence, optimalkan, solusi): pakai bahasa pemilik usaha' };
  if (/^\s*(halo|hai|selamat (pagi|siang|sore|malam))\b[^\n]{0,30}(tim|team)\b/i.test(body)) return { ok: false, alasan: 'sapaan massal ("Halo tim X")' };
  if ((body.match(/\?/g) ?? []).length !== 1) return { ok: false, alasan: 'harus tepat SATU pertanyaan jelas sebagai ajakan (bukan pernyataan "silakan balas")' };
  if (tahap === 2 && /(follow ?up|menindaklanjuti|mengingatkan|sekadar|belum sempat|apakah sudah (membaca|menerima))/i.test(body)) return { ok: false, alasan: 'follow up harus membawa sudut baru, bukan "sekadar mengingatkan"' };
  if (tahap === 1 && !(d?.temuan && String(d.temuan).trim().length >= 20)) return { ok: false, alasan: 'temuan spesifik wajib (min 20 karakter)' };
  return { ok: true, alasan: null };
}
export const FOLLOWUP_AFTER_DAYS = 3;
/**
 * Murni: item tahap 1 yang jatuh tempo follow up. Syarat: sudah terkirim >= N hari, terbukti ada di kotak surat (verifiedAt), belum ada tahap 2,
 * kotak surat sudah dicek setelah hari jatuh tempo (mailboxCheckedAtMs) dan tidak ada balasan, dan tidak ditandai membalas/menghubungi lewat WhatsApp.
 * contacts = { "<alamat>": { replied?, whatsapp? } }.
 */
export function dueFollowUps(queue, { nowMs, contacts = {}, mailboxCheckedAtMs = 0, afterDays = FOLLOWUP_AFTER_DAYS } = {}) {
  const has2 = new Set(queue.filter((q) => (q.tahap ?? 1) === 2).map((q) => q.to));
  return queue.filter((q) => {
    if ((q.tahap ?? 1) !== 1 || q.status !== 'terkirim' || !q.sentAt || !q.verifiedAt || q.replied || has2.has(q.to)) return false;
    const c = contacts[q.to] ?? {}; if (c.replied || c.whatsapp) return false;
    const due = Date.parse(q.sentAt) + afterDays * 86400000;
    return nowMs >= due && mailboxCheckedAtMs >= due; // kotak surat harus dicek SESUDAH jatuh tempo, supaya balasan terbaru terlihat
  });
}
/** Murni: badan akhir = isi + tanda tangan (nama, Mega Class Digital, website, WhatsApp owner). Teks biasa, tanpa baris STOP. */
export function composeBody(body, settings = {}) {
  const nama = String(settings.tanda_tangan ?? '').trim().split('\n')[0].trim() || 'Farrel';
  const wa = String(settings.wa_nomor ?? '').replace(/\D/g, '').replace(/^0/, '62');
  const ttd = [nama, BRAND, 'https://megaclassdigital.com', wa ? `WhatsApp: https://wa.me/${wa}` : null].filter(Boolean).join('\n');
  return `${String(body).trim()}\n\n${ttd}`;
}


export { validateEmailDraftEn, composeBodyEn, BLOCKED_TLDS } from './email-en.mjs';
