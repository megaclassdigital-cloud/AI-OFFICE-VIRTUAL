// capacity-core.mjs — keputusan MURNI (tanpa I/O, dites) tentang KAPASITAS MODEL saat kuota/limit habis (15 Nov 2026, usul owner).
// Masalah yang diselesaikan: saat Claude kena limit, failover turun ke model cadangan. Model gratis/lemah menghasilkan keluaran tidak valid,
// pekerjaan terblokir, pemutus (breaker) mati 6 jam, dan kuota terbuang. Aturan di sini: LEBIH BAIK MEMPRODUKSI LEBIH SEDIKIT daripada
// memproduksi sampah. Tiga tingkat:
//   normal : semua agen yang dibutuhkan masih bisa memakai model PRIORITAS UTAMA (entri pertama rantainya).
//   hemat  : ada agen yang model utamanya terblokir tetapi masih punya model cadangan KUAT -> produksi dikurangi (konten baru dibatasi,
//            paralelisme turun ke 1), pekerjaan yang sudah berjalan diselesaikan dulu.
//   darurat: ada agen yang SEMUA model kuatnya terblokir (tersisa hanya model lemah/gratis) -> JANGAN mulai konten baru, dan tahap yang
//            sedang berjalan DITAHAN (tidak menghabiskan percobaan, tidak diblokir) sampai model kuat pertama pulih.
// Model "lemah" = entri gratis (opencode free, nemotron, mimo, glm, lightning, deepseek) atau yang diberi `"tier":"lemah"` di agent-models.json;
// `"tier":"kuat"` memaksa kuat. Gemini berkunci (kuota 20/hari per model) dan ChatGPT/Claude tergolong kuat.
export const HOUR = 3_600_000;
export const MAX_HOLD_MS = 60 * 60_000; // satu tahan tidak lebih dari 1 jam (cek ulang berkala, jaga-jaga blokir dihapus manual)
export const CAPACITY_DEFAULTS = Object.freeze({ hematMaxPerDay: 1, hematMaxActive: 1, daruratHoldsNewContent: true });

const WEAK_RE = /(?:^|[/\-_ ])(?:free|nemotron|mimo|glm|lightning|deepseek)(?:$|[/\-_ .:])|gratis/i;
export function isWeak(entry) {
  if (!entry) return true;
  if (entry.tier === 'lemah') return true;
  if (entry.tier === 'kuat') return false;
  const hay = [entry.id, entry.label, entry.adapterConfig?.model].filter(Boolean).join(' ');
  return WEAK_RE.test(hay);
}
const blockedUntil = (blocked, id, nowMs) => { const t = blocked?.[id]; return Number.isFinite(t) && t > nowMs ? t : null; };

/** Kapasitas satu agen. chain = entri rantai; blocked = { id: untilMs }. */
export function agentCapacity({ chain = [], blocked = {}, nowMs }) {
  const strong = chain.filter((e) => !isWeak(e));
  const free = strong.filter((e) => blockedUntil(blocked, e.id, nowMs) === null);
  const primary = chain[0] ?? null;
  const primaryBlocked = !!primary && blockedUntil(blocked, primary.id, nowMs) !== null;
  const untils = strong.map((e) => blockedUntil(blocked, e.id, nowMs)).filter((t) => t !== null);
  return {
    strongAvailable: free.length > 0,
    primaryBlocked,
    primaryOk: !!primary && !primaryBlocked,
    bestStrong: free[0]?.id ?? null,
    nextStrongMs: free.length ? null : untils.length ? Math.min(...untils) : null, // kapan model kuat PERTAMA pulih
  };
}

/**
 * agents: { Nama: { chain, blocked } }; needed: nama agen yang dibutuhkan pipeline (bawaan: semua kecuali Manager).
 * @returns {{ level:'normal'|'hemat'|'darurat', reason:string, retryAtMs:number|null, agents:Object, exhausted:string[], degraded:string[] }}
 */
export function capacityLevel({ agents = {}, needed = null, nowMs }) {
  const names = (needed ?? Object.keys(agents).filter((n) => n !== 'Manager')).filter((n) => agents[n]);
  const per = {}; const exhausted = []; const degraded = [];
  for (const n of names) {
    const c = agentCapacity({ chain: agents[n].chain, blocked: agents[n].blocked, nowMs }); per[n] = c;
    if (!c.strongAvailable) exhausted.push(n); else if (c.primaryBlocked) degraded.push(n);
  }
  if (exhausted.length) {
    const ts = exhausted.map((n) => per[n].nextStrongMs).filter((t) => Number.isFinite(t));
    const retryAtMs = ts.length ? Math.max(...ts) : null; // semua agen yang habis harus pulih
    return { level: 'darurat', retryAtMs, agents: per, exhausted, degraded, reason: `model kuat habis untuk ${exhausted.join(', ')}${retryAtMs ? '; pulih sekitar ' + new Date(retryAtMs).toISOString().slice(11, 16) + ' UTC' : ''}` };
  }
  if (degraded.length) return { level: 'hemat', retryAtMs: null, agents: per, exhausted, degraded, reason: `model utama terblokir untuk ${degraded.join(', ')}; memakai cadangan kuat, produksi dikurangi` };
  return { level: 'normal', retryAtMs: null, agents: per, exhausted, degraded, reason: 'model utama tersedia' };
}

/** Pengaruh tingkat kapasitas pada gerbang konten baru. Mengembalikan { allow, code, reason, retryAtMs?, maxPerDay?, maxActive? }. */
export function capacityGate(cap, settings = {}, base = {}) {
  const s = { ...CAPACITY_DEFAULTS, ...(settings ?? {}) };
  if (!cap || cap.level === 'normal') return { allow: true, maxPerDay: base.maxPerDay, maxActive: base.maxActive };
  if (cap.level === 'darurat' && s.daruratHoldsNewContent) return { allow: false, code: 'limit-model', reason: `Mode darurat limit: ${cap.reason}; konten baru ditahan, yang berjalan menunggu`, retryAtMs: cap.retryAtMs ?? null };
  return {
    allow: true,
    maxPerDay: Math.min(base.maxPerDay ?? Infinity, s.hematMaxPerDay), maxActive: Math.min(base.maxActive ?? Infinity, s.hematMaxActive),
    note: `Mode hemat limit: ${cap.reason}`,
  };
}

/**
 * Untuk tahap yang sedang berjalan: haruskah ditahan karena agennya tidak punya model kuat? Mengembalikan { hold:false } atau { hold:true, untilMs, reason }.
 */
export function stageHold(cap, agentName, nowMs) {
  const c = cap?.agents?.[agentName];
  if (!c || c.strongAvailable) return { hold: false };
  const until = Math.min(c.nextStrongMs ?? nowMs + MAX_HOLD_MS, nowMs + MAX_HOLD_MS);
  return { hold: true, untilMs: Math.max(until, nowMs + 60_000), reason: `${agentName}: semua model kuat terblokir; menunggu pulih` };
}
