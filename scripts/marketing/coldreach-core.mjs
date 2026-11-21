// coldreach-core.mjs — logika MURNI cold reach Marketing (dites): kapan boleh kirim, batas harian bertahap, dan laporan malam dari buku catatan.
// Tidak mengirim apa pun. Pengirim WhatsApp (setelah login QR) wajib memanggil canSendNow() dan mencatat ke ledger lewat appendEntry().
import fs from 'node:fs';
import path from 'node:path';

export const TYPES = Object.freeze(['research', 'sent', 'fail', 'reply', 'hot', 'optout']);
const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const localMin = (ms, off) => { const d = new Date(ms + off * 60000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const dayKey = (ms, off = 420) => new Date(ms + off * 60000).toISOString().slice(0, 10);

/** Batas kirim per hari menurut umur kampanye (hari ke-0 = startDate). Tanpa startDate: 0 (belum login WhatsApp). */
export function dailyCap(cfg, nowMs) {
  if (!cfg.startDate) return 0;
  const age = Math.floor((Date.parse(dayKey(nowMs, cfg.timezoneOffsetMinutes)) - Date.parse(cfg.startDate)) / 86400000);
  if (!Number.isFinite(age) || age < 0) return 0;
  return [...cfg.ramp].filter((r) => age >= r.fromDay).sort((a, b) => b.fromDay - a.fromDay)[0]?.maxPerDay ?? 0;
}

/**
 * @param {{ now:number, cfg:object, sentToday:number, lastSentAtMs?:number|null, jitterMin?:number }} a  jitterMin disuntik agar dapat dites; produksi: acak 0..cfg.jitterMinutes
 * @returns {{ allow:boolean, code:string, reason:string }}
 */
export function canSendNow({ now, cfg, sentToday, lastSentAtMs = null, jitterMin = Math.random() * (cfg.jitterMinutes ?? 0), settings = null }) {
  if (!cfg.startDate) return { allow: false, code: 'belum-login', reason: 'WhatsApp belum login (QR); startDate kosong' };
  // Pengaturan owner dari admin situs (outreach-settings.json): bisa mematikan atau menurunkan batas, tidak pernah menaikkan di atas tangga pemanasan.
  if (settings && settings.wa_aktif !== true) return { allow: false, code: 'dimatikan-admin', reason: 'pengiriman WhatsApp dimatikan di pengaturan admin' };
  const cap = settings && Number.isFinite(settings.wa_maks_per_hari) ? Math.min(dailyCap(cfg, now), settings.wa_maks_per_hari) : dailyCap(cfg, now);
  if (sentToday >= cap) return { allow: false, code: 'batas-harian', reason: `batas harian ${cap} tercapai` };
  if ((cfg.skipDays ?? []).includes(new Date(now + cfg.timezoneOffsetMinutes * 60000).getUTCDay())) return { allow: false, code: 'hari-libur', reason: 'hari ini dilewati (skipDays)' };
  const m = localMin(now, cfg.timezoneOffsetMinutes);
  if (m < hm(cfg.sendWindow.start) || m >= hm(cfg.sendWindow.end)) return { allow: false, code: 'luar-jam', reason: `di luar jendela ${cfg.sendWindow.start}-${cfg.sendWindow.end}` };
  if (lastSentAtMs && now - lastSentAtMs < (cfg.intervalMinutes + jitterMin) * 60000) return { allow: false, code: 'jeda', reason: `jeda ${cfg.intervalMinutes} menit antar pesan belum lewat` };
  return { allow: true, code: 'boleh', reason: 'boleh kirim' };
}

export const isOptOut = (text, cfg) => (cfg.optOutWords ?? []).some((w) => new RegExp(`\\b${w}\\b`, 'i').test(String(text ?? '')));

export function appendEntry(file, entry, now = Date.now()) {
  if (!TYPES.includes(entry.type)) throw new Error('tipe ledger tidak dikenal: ' + entry.type);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at: new Date(now).toISOString(), ...entry }) + '\n');
}
export const readEntries = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export function summarize(entries, key, off = 420) {
  const day = entries.filter((e) => dayKey(Date.parse(e.at), off) === key);
  const c = (t, es = day) => es.filter((e) => e.type === t).length;
  const all = { fail: c('fail', entries), sent: c('sent', entries), reply: c('reply', entries), hot: c('hot', entries), research: c('research', entries), optout: c('optout', entries) };
  const today = { fail: c('fail'), sent: c('sent'), reply: c('reply'), hot: c('hot'), research: c('research'), optout: c('optout') };
  const sources = {}; for (const e of day.filter((x) => x.type === 'research')) sources[e.source ?? 'lain'] = (sources[e.source ?? 'lain'] ?? 0) + 1;
  return { key, today, all, sources, replyRate: pct(all.reply, all.sent), hotOfSent: pct(all.hot, all.sent), hotOfReplies: pct(all.hot, all.reply) };
}

export function renderNightlyReport(s, { cap = null } = {}) {
  const src = Object.entries(s.sources).map(([k, v]) => `${k} ${v}`).join(', ') || 'belum ada';
  return [
    `# Laporan malam cold reach Marketing, ${s.key}`,
    '',
    '## Yang dikerjakan hari ini',
    `- Riset database: ${s.today.research} prospek baru masuk daftar (sumber: ${src}).`,
    `- Pesan terkirim: ${s.today.sent}${cap != null ? ` dari batas ${cap}/hari` : ''}.`,
    `- Gagal terkirim: ${s.today.fail ?? 0} (kumulatif ${s.all.fail ?? 0}); detail alasan ada di ledger (type fail).`,
    `- Balasan masuk: ${s.today.reply}; di antaranya prospek panas: ${s.today.hot}; minta berhenti: ${s.today.optout}.`,
    '',
    '## Keberhasilan (kumulatif sejak mulai)',
    `- Total terkirim ${s.all.sent}, balasan ${s.all.reply} (${s.replyRate}% dari terkirim).`,
    `- Prospek panas ${s.all.hot}: ${s.hotOfSent}% dari terkirim, ${s.hotOfReplies}% dari balasan.`,
    '',
    s.all.sent === 0 ? '> Belum ada pesan terkirim (menunggu login WhatsApp atau jam kirim). Angka persen akan terisi setelah ada data.' : '> Angka dihitung KODE dari ledger, bukan perkiraan agen.',
  ].join('\n');
}
