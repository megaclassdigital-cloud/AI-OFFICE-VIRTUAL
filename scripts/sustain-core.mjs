// sustain-core.mjs — keputusan pemulihan mandiri (kantor tetap bekerja tanpa dipantau). Murni: tanpa I/O, waktu dioper.
// Tiga kemampuan: (1) mencoba ulang tahap yang terblokir karena gangguan INFRASTRUKTUR (bukan karena mutu), (2) membersihkan status "error" basi pada agen
// yang tidak sedang bekerja, (3) bila gambar asli tak kunjung bisa diambil pada konten otomatis, kembali ke Designer untuk desain tanpa gambar itu.
const MIN = 60_000; const HOUR = 60 * MIN;

/** Penyebab gangguan infrastruktur (layak dicoba ulang). Penolakan mutu/QA/validasi TIDAK termasuk. */
export const INFRA_RE = /Process lost|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|socket hang up|timed out|timeout|Adapter failed|adapter_failed|claude_auth_required|rate.?limit|\b(?:429|502|503|504)\b|overloaded|plugin|tool tidak terdaftar|jaringan|network|child pid|exceeded your current quota|quota/i;
/** Penolakan mutu oleh QA (setelah putaran revisi): bukan kegagalan teknis, jadi tidak diulang otomatis. */
export const QA_REJECT_RE = /QA (?:masih )?menolak|ditolak QA/i;
export const isQaRejection = (reason) => QA_REJECT_RE.test(String(reason ?? ''));
export const isInfraBlock =(reason) => INFRA_RE.test(String(reason ?? '')) || SESSION_RESET_RE.test(String(reason ?? ''));
/** Sesi model lama tidak bisa dilanjutkan (mis. opencode: "Requests ending with a model turn are not supported"): ulang TANPA reset sesi akan gagal terus. */
export const SESSION_RESET_RE = /ending with a model turn|cannot resume|session (?:not found|expired|invalid)|invalid session/i;
export const needsSessionReset = (reason) => SESSION_RESET_RE.test(String(reason ?? ''));

export const SUSTAIN_DEFAULTS = Object.freeze({
  autoRetryMax: 2,              // percobaan ulang otomatis per job
  autoRetryWindowHours: 6,      // hanya untuk blokir yang baru terjadi
  autoRetryAfterMinutes: 3,     // beri Paperclip/plugin waktu pulih dulu
  healEveryMinutes: 3,          // sapuan status error agen
  healActiveErrorMinutes: 15,   // agen yang dipegang tahap aktif: error harus lebih tua dari ini sebelum dipulihkan
  healMinErrorMinutes: 4,      // error harus sudah setua ini (jangan menyapu yang baru saja gagal)
  holdFallbackMinutes: 30,      // gambar asli tak kunjung ada pada konten otomatis => desain tanpa gambar itu
  holdFallbackMax: 2,           // maksimal putaran kembali ke Designer karena gambar
  autoRearmMinutes: 45,         // jatah coba ulang habis: sesudah selang ini jatah diisi lagi (agar konten tetap jalan tanpa klik owner), kecuali blokir kuota yang menunggu pergantian model
  autoRearmMax: 4,              // pengisian ulang jatah per job
  autoResumeMinutes: 20,        // jeda otomatis pemutus token: dilanjutkan sendiri sesudah selang ini
  autoResumeMax: 3,             // lanjut-otomatis per 24 jam (pagar agar kegagalan tak berputar selamanya)
});

/**
 * Apakah job terblokir ini dicoba ulang sekarang?
 * ctx: { job (entri riwayat), nowMs, paperclipOk, anotherActive:boolean, settings }
 */
export function decideAutoRetry({ job, nowMs, paperclipOk, anotherActive, settings = {}, agentEntryNow = null }) {
  const s = { ...SUSTAIN_DEFAULTS, ...settings };
  if (!job || job.phase !== 'blocked') return { retry: false, code: 'bukan-terblokir' };
  if (!paperclipOk) return { retry: false, code: 'paperclip-belum-sehat' };
  if (anotherActive) return { retry: false, code: 'ada-job-aktif' };
  if (!(job.stageIndex >= 0)) return { retry: false, code: 'belum-ada-tahap' };
  // Semua kegagalan SELAIN penolakan QA dicoba ulang otomatis (maks autoRetryMax): batas waktu tahap, finalisasi/handoff, keluaran agen yang tetap ditolak gerbang, dst.
  // Penolakan QA tetap milik owner (revisi/approval), bukan diulang diam-diam.
  if (isQaRejection(job.blockReason)) return { retry: false, code: 'bukan-infrastruktur', reason: job.blockReason ?? null };
  const quotaBlock = /quota|exceeded your current/i.test(String(job.blockReason ?? ''));
  const modelChanged = !!(job.blockAgentEntry && agentEntryNow && agentEntryNow !== job.blockAgentEntry);
  const exhausted = (job.autoRetries ?? 0) >= s.autoRetryMax;
  const endedAt = job.endedMs ?? 0;
  // Jatah habis tidak lagi berarti menunggu klik owner: jatah diisi ulang bila model agen sudah berganti, atau (selain kuota) sesudah autoRearmMinutes, maksimal autoRearmMax kali.
  const rearm = exhausted && (modelChanged || (!quotaBlock && !!endedAt && nowMs - endedAt >= s.autoRearmMinutes * MIN && (job.autoRearms ?? 0) < s.autoRearmMax));
  if (exhausted && !rearm) return { retry: false, code: 'jatah-habis' };
  // Kuota model habis: mengulang SEBELUM failover memindah model hanya membuang run dan membuat agen 'sibuk' sehingga failover tidak bisa berpindah. Tunggu model berganti.
  if (/quota|exceeded your current/i.test(String(job.blockReason ?? ''))) {
    if (job.blockAgentEntry && agentEntryNow && agentEntryNow === job.blockAgentEntry) return { retry: false, code: 'tunggu-failover' };
    if (!job.blockAgentEntry && nowMs - (job.endedMs ?? 0) < 20 * MIN) return { retry: false, code: 'tunggu-failover' };
  }
  const ended = job.endedMs ?? 0;
  if (!ended || nowMs - ended > (quotaBlock ? 24 : s.autoRetryWindowHours) * HOUR) return { retry: false, code: 'terlalu-lama' };
  if (nowMs - ended < s.autoRetryAfterMinutes * MIN) return { retry: false, code: 'tunggu-pulih', waitMs: s.autoRetryAfterMinutes * MIN - (nowMs - ended) };
  return { retry: true, code: 'coba-ulang', attempt: rearm ? 1 : (job.autoRetries ?? 0) + 1, rearm };
}

/**
 * Jeda otomatis pemutus token dilanjutkan sendiri? Hanya bila jeda itu buatan pemutus (berkas settings terakhir ditulis oleh pemutus, bukan owner), sudah cukup lama,
 * dan jatah lanjut-otomatis 24 jam belum habis. Jeda owner tidak pernah disentuh. Murni.
 */
export function decideAutoResume({ autoPause, settingsMtimeMs, nowMs, resumes = [], settings = {} }) {
  const s = { ...SUSTAIN_DEFAULTS, ...settings };
  if (!autoPause?.at) return { resume: false, code: 'bukan-jeda-otomatis' };
  if (settingsMtimeMs > autoPause.at + 10_000) return { resume: false, code: 'jeda-owner' };
  if (nowMs - autoPause.at < s.autoResumeMinutes * MIN) return { resume: false, code: 'tunggu', waitMs: s.autoResumeMinutes * MIN - (nowMs - autoPause.at) };
  if (resumes.filter((t) => nowMs - t < 24 * HOUR).length >= s.autoResumeMax) return { resume: false, code: 'jatah-habis' };
  return { resume: true, code: 'lanjut-otomatis' };
}

/**
 * Agen berstatus "error" yang aman dipulihkan (resume): tidak sedang dipegang tahap aktif, errornya sudah cukup lama.
 * agents: [{ id, name, status, updatedAt|lastHeartbeatAt }]; activeAgentName: agen tahap yang sedang berjalan (tidak disentuh).
 */
export function agentsToHeal({ agents, activeAgentName, nowMs, settings = {}, keepPaused = [] }) {
  const s = { ...SUSTAIN_DEFAULTS, ...settings };
  return (agents ?? []).filter((a) => {
    // Agen 'paused' dipulihkan HANYA bila ia agen tahap yang sedang aktif: tahap itu pasti ditolak Paperclip ("assignee not invokable", kasus Designer EDU-374 1 Nov 2026) dan tidak akan jalan sendiri.
    // Agen paused lain tetap dihormati (bisa dijeda owner sengaja); QA yang dijeda finalisasi dikecualikan lewat keepPaused.
    if (a.status === 'paused') { if (keepPaused.includes(a.name) || a.name !== activeAgentName) return false; } else if (a.status !== 'error') return false;
    const t = Date.parse(a.lastHeartbeatAt ?? a.updatedAt ?? '') || 0;
    // Agen yang dipegang tahap aktif tetap dibiarkan sebentar (mungkin baru gagal dan sedang dicoba ulang), tetapi bila error-nya sudah lama
    // berarti tidak ada run yang hidup: tahap menunggu agen yang tidak akan pernah bangun (kasus QA EDU-276), sehingga harus dipulihkan juga.
    const minMin = a.name === activeAgentName ? s.healActiveErrorMinutes : s.healMinErrorMinutes;
    return !t || nowMs - t >= minMin * MIN;
  });
}

/** Gambar asli tak kunjung bisa diambil: kembali ke Designer? Hanya konten otomatis, setelah menunggu cukup lama, dengan jatah putaran. */
export function holdFallbackDecision({ auto, sinceMs, nowMs, rounds = 0, settings = {} }) {
  const s = { ...SUSTAIN_DEFAULTS, ...settings };
  if (!auto) return { fallback: false, code: 'bukan-otomatis' };
  if (rounds >= s.holdFallbackMax) return { fallback: false, code: 'jatah-habis' };
  if (!sinceMs || nowMs - sinceMs < s.holdFallbackMinutes * MIN) return { fallback: false, code: 'belum-waktunya' };
  return { fallback: true, code: 'desain-tanpa-gambar' };
}

/**
 * Finalisasi (finalize-production) gagal karena pemeriksaan deterministik QA menolak dan MEMINTA REVISI ke departemen (qa.action = return_to_<tahap>):
 * itu bukan blokir infrastruktur maupun fatal, melainkan putaran revisi QA yang harus dirutekan (seperti qaReturn dari qa-result.json).
 * Mengembalikan { to, rounds } atau null bila baris terakhir bukan hasil seperti itu.
 */
export function parseFinalizeReturn(line) {
  let d; try { d = JSON.parse(String(line ?? '')); } catch { return null; }
  const act = String(d?.qa?.action ?? '');
  const m = /^return_to_(researcher|copywriter|designer)$/.exec(act);
  if (!m) return null;
  const routeTo = [].concat(d.qa.routeTo ?? []).map(String);
  return { to: routeTo.includes(m[1]) ? m[1] : (routeTo[0] ?? m[1]), reason: String(d.qa.reason ?? '').slice(0, 200), rounds: d.qa.rounds ?? null };
}

/**
 * Pangkas properti yang TIDAK ada di skema (hanya pada objek ber-additionalProperties:false), rekursif lewat properties/items/$ref lokal.
 * Hanya bentuk: nilai yang dikenal tidak diubah, kekurangan properti wajib tidak ditebak (tetap ditolak skema). Mengembalikan { data, changes }.
 * Model kecil sering menambah properti seperti "title"/"conclusion" pada tiap hasil; satu putaran agen penuh terbuang per penolakan.
 */
export function pruneToSchema(data, schema, path = '', root = schema, changes = []) {
  const resolve = (s) => { let cur = s; for (let i = 0; i < 8 && cur && cur.$ref; i++) { const m = /^#\/\$defs\/(.+)$/.exec(cur.$ref); cur = m ? root.$defs?.[m[1]] : null; } return cur; };
  const sc = resolve(schema);
  if (!sc) return { data, changes };
  if (Array.isArray(data)) { return { data: data.map((x, i) => pruneToSchema(x, sc.items, `${path}/${i}`, root, changes).data), changes }; }
  if (data && typeof data === 'object' && sc.properties) {
    const out = {};
    for (const [k, v] of Object.entries(data)) {
      if (!(k in sc.properties)) { if (sc.additionalProperties === false) { changes.push(`${path || '(root)'}: properti "${k}" dibuang`); continue; } out[k] = v; continue; }
      out[k] = pruneToSchema(v, sc.properties[k], `${path}/${k}`, root, changes).data;
    }
    return { data: out, changes };
  }
  return { data, changes };
}

/** Penyebab blokir yang berasal dari GERBANG keluaran (bukan infrastruktur): sesudah perbaikan mekanis di kode, menilai ulang keluaran yang ada layak dicoba. */
export const GATE_BLOCK_RE = /tetap tidak lolos|render gagal|belum lolos gerbang|Validasi desain/i;

/** Nilai ulang otomatis (tanpa mengulang agen) untuk blokir gerbang, maks 2x per job, hanya yang baru. */
export function decideAutoRecheck({ job, nowMs, anotherActive, settings = {} }) {
  const s = { ...SUSTAIN_DEFAULTS, autoRecheckMax: 2, ...settings };
  if (!job || job.phase !== 'blocked' || !(job.stageIndex >= 0)) return { recheck: false, code: 'bukan-terblokir' };
  if (anotherActive) return { recheck: false, code: 'ada-job-aktif' };
  if (!GATE_BLOCK_RE.test(String(job.blockReason ?? ''))) return { recheck: false, code: 'bukan-gerbang' };
  if ((job.autoRechecks ?? 0) >= s.autoRecheckMax) return { recheck: false, code: 'jatah-habis' };
  const ended = job.endedMs ?? 0;
  if (!ended || nowMs - ended > 6 * HOUR) return { recheck: false, code: 'terlalu-lama' };
  if (nowMs - ended < 2 * MIN) return { recheck: false, code: 'tunggu' };
  return { recheck: true, code: 'nilai-ulang', attempt: (job.autoRechecks ?? 0) + 1 };
}

/**
 * Konten OTOMATIS yang berhenti di QA (jatah revisi habis / needs_human): serahkan ke antrean approval owner (owner tetap memutuskan; keputusan owner 17 Okt 2026),
 * sekali per job. Brief owner tidak pernah diserahkan otomatis. Dikendalikan settings.autoHandoffToOwner (bawaan true).
 */
export function decideAutoHandoff({ job, nowMs, anotherActive, settings = {} }) {
  if (settings.autoHandoffToOwner === false) return { handoff: false, code: 'dimatikan' };
  if (!job || job.phase !== 'blocked' || job.stageIndex !== 4) return { handoff: false, code: 'bukan-qa' };
  // Keputusan owner 26 Okt 2026: konten yang berhenti di QA TIDAK boleh menggantung di "perlu keputusan"; semua (juga brief owner) langsung ke antrean approval, owner tetap yang memutuskan.
  if ((job.autoHandoffs ?? (job.autoHandoff ? 1 : 0)) >= 3) return { handoff: false, code: 'sudah' }; // maks 3x: finalisasi bisa gagal sesaat (hitungan putaran, jaringan)
  if (anotherActive) return { handoff: false, code: 'ada-job-aktif' };
  if (!/QA masih menolak|needs_human|putaran|jatah|finalisasi QA gagal/i.test(String(job.blockReason ?? ''))) return { handoff: false, code: 'bukan-jatah-qa' };
  const ended = job.endedMs ?? 0;
  if (!ended || nowMs - ended > 7 * 24 * HOUR) return { handoff: false, code: 'terlalu-lama' };
  if (nowMs - ended < 1 * MIN) return { handoff: false, code: 'tunggu' };
  return { handoff: true, code: 'serahkan-ke-owner' };
}

/**
 * Issue tahap yang diblokir Paperclip ("original assignee is not invokable") padahal produksinya SEDANG berjalan dengan issue tahap yang lebih baru: issue lama itu sudah
 * DIGANTIKAN dan hanya membuat agen (mis. QA) tampak "butuh manusia" di Pojok Bug. Aman dibatalkan walau komentar terakhirnya milik agen. Murni.
 */
export function supersededBlockedStage({ title, status, id, liveStageIds, runningProds, knownStageIds }) {
  const m = /^(EDU-[0-9]+) · [A-Za-z]+/.exec(String(title ?? ''));
  if (!m || status !== 'blocked' || liveStageIds?.has(id)) return false;
  if (runningProds?.has(m[1])) return true;
  // Yatim: tidak dirujuk job mana pun (aktif, pengikut, maupun riwayat) sehingga tak ada yang akan melanjutkannya.
  return !!knownStageIds && !knownStageIds.has(id);
}

/** Umpan balik untuk Designer saat gambar tak tersedia. */
export function fallbackFeedback(missing, minutes) {
  const list = (missing ?? []).map((m) => `- ${m.file}${m.reason ? ` (${String(m.reason).slice(0, 100)})` : ''}`).join('\n');
  return `Gambar asli berikut TIDAK bisa diambil setelah ±${Math.round(minutes)} menit dan tidak akan tersedia:\n${list}\n` +
    'Tulis ulang carousel-design.json TANPA gambar itu: pakai template yang tidak memakai slot gambar (angka besar, kutipan, poin, perbandingan, ajakan), atau aset tetap brand kit (logo EdukasiAI). ' +
    'Hapus entri itu dari asset-requests.json. Jangan mengganti dengan gambar lain yang tidak terverifikasi, dan jangan memakai placeholder.';
}

/** Batas sesi/pemakaian langganan Claude ("You've hit your session limit · resets 2pm (Asia/Jakarta)"): bukan gangguan sesaat; pekerjaan baru bisa jalan lagi setelah jam reset. */
export const SESSION_LIMIT_RE = /hit your (?:\w+ )?limit|reached your (?:\w+ )?limit|session limit|usage limit|limit .{0,30}resets/i;
export const isSessionLimit = (reason) => SESSION_LIMIT_RE.test(String(reason ?? ''));

const zoneOffsetMs = (tz, ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
};

/** Kapan limit di-reset menurut pesan ("resets 2pm (Asia/Jakarta)"): kejadian jam dinding itu PERTAMA sesudah refMs (waktu gagal). null bila tak terbaca. */
export function limitResetAtMs(reason, refMs) {
  const m = /resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]+)\))?/i.exec(String(reason ?? ''));
  if (!m || !Number.isFinite(refMs)) return null;
  let h = Number(m[1]) % 12; if (/pm/i.test(m[3])) h += 12;
  const tz = m[4] || 'UTC'; const min = Number(m[2] ?? 0);
  try {
    const off = zoneOffsetMs(tz, refMs);
    const base = Math.floor((refMs + off) / 86_400_000) * 86_400_000;
    let at = base + (h * 60 + min) * 60_000 - off;
    if (at <= refMs) at += 86_400_000;
    return at;
  } catch { return null; }
}

/** Lanjutkan job yang berhenti karena limit sesi, sesudah jam reset (+ jeda kecil). Tidak memakai jatah percobaan infrastruktur; maks 3x per job. */
export function decideLimitResume({ job, nowMs, anotherActive, graceMs = 2 * MIN, fallbackWaitMs = 5 * HOUR }) {
  if (!job || job.phase !== 'blocked') return { resume: false, code: 'bukan-terblokir' };
  if (!isSessionLimit(job.blockReason)) return { resume: false, code: 'bukan-limit' };
  if (anotherActive) return { resume: false, code: 'ada-job-aktif' };
  if (!(job.stageIndex >= 0)) return { resume: false, code: 'belum-ada-tahap' };
  if ((job.limitResumes ?? 0) >= 3) return { resume: false, code: 'jatah-habis' };
  const ref = job.endedMs ?? nowMs;
  const at = (limitResetAtMs(job.blockReason, ref) ?? ref + fallbackWaitMs) + graceMs;
  if (nowMs < at) return { resume: false, code: 'menunggu-reset', resumeAtMs: at, waitMs: at - nowMs };
  return { resume: true, code: 'lanjut-setelah-reset', resumeAtMs: at, attempt: (job.limitResumes ?? 0) + 1 };
}
