// email-report.mjs — ringkasan harian email cold reach (MURNI, dari ledger + antrean) untuk laporan malam: terkirim, GAGAL beserta alasannya, per pasar,
// balasan, dan umpan balik (apa yang dibalas). Angka dihitung kode, bukan perkiraan agen.
const day = (iso, off = 420) => new Date(Date.parse(iso) + off * 60000).toISOString().slice(0, 10);
const MARKETS = ['id', 'eu', 'us'];

/** ledger = entri email ({at,type:'sent'|'fail'|'warmup',to,market?,hasil?}); queue = item antrean ({to,market?,status,replied?,replyNote?,subject,nama,sentAt?}). */
export function summarizeEmail(ledger, queue, key, { cap = null } = {}) {
  const today = ledger.filter((e) => day(e.at) === key);
  const by = (list, m) => list.filter((e) => (e.market ?? 'id') === m);
  const sent = today.filter((e) => e.type === 'sent'); const fail = today.filter((e) => e.type === 'fail');
  const reasons = {}; for (const f of fail) reasons[f.hasil ?? 'tak-diketahui'] = (reasons[f.hasil ?? 'tak-diketahui'] ?? 0) + 1;
  const sentAll = queue.filter((q) => q.status === 'terkirim'); const replied = sentAll.filter((q) => q.replied);
  const repliedToday = replied.filter((q) => q.repliedAt && day(q.repliedAt) === key);
  const perMarket = Object.fromEntries(MARKETS.map((m) => [m, { sent: by(sent, m).length, fail: by(fail, m).length, ready: queue.filter((q) => q.status === 'siap' && (q.market ?? 'id') === m).length, replied: replied.filter((q) => (q.market ?? 'id') === m).length, sentAll: sentAll.filter((q) => (q.market ?? 'id') === m).length }]));
  return { key, cap, sent: sent.length, fail: fail.length, reasons, perMarket, sentAll: sentAll.length, replied: replied.length, repliedToday: repliedToday.map((q) => ({ nama: q.nama, to: q.to, market: q.market ?? 'id', catatan: q.replyNote ?? '', subject: q.subject })) };
}

export function renderEmailSection(s) {
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const rows = Object.entries(s.perMarket).map(([m, v]) => `- ${m.toUpperCase()}: terkirim ${v.sent}, gagal ${v.fail}, antrean siap ${v.ready}, balasan kumulatif ${v.replied} dari ${v.sentAll} terkirim (${pct(v.replied, v.sentAll)}%).`);
  const reasons = Object.entries(s.reasons).map(([k, v]) => `${k} ${v}`).join(', ') || 'tidak ada';
  const gap = s.cap != null ? (s.sent >= s.cap ? 'target hari ini tercapai.' : `kurang ${s.cap - s.sent} dari batas ${s.cap}; penyebab dominan: ${s.sent === 0 && s.fail === 0 ? 'antrean/jendela (cek antrean siap per pasar di atas)' : 'lihat alasan gagal'}.`) : '';
  const fb = s.repliedToday.length
    ? s.repliedToday.map((r) => `  - ${r.nama ?? r.to} (${r.market.toUpperCase()}): subjek "${r.subject}" lalu balasan: ${r.catatan || '(tanpa catatan)'}`).join('\n')
    : '  - belum ada balasan baru hari ini.';
  return ['', '## Email', `- Terkirim ${s.sent}, GAGAL ${s.fail} (alasan: ${reasons}). ${gap}`, ...rows, `- Total terkirim ${s.sentAll}, balasan ${s.replied} (${pct(s.replied, s.sentAll)}%).`, '', '### Umpan balik hari ini (dipelajari agen penulis draf)', fb].join('\n');
}
