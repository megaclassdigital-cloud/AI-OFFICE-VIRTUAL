// outreach-report.mjs — laporan cold reach (WhatsApp + email) yang dibuat KODE dari berkas lokal, lalu dikirim db-sync.mjs ke admin situs (tab "Cold reach").
// Isi: status pengiriman, RENCANA KIRIM EMAIL hari ini (slot acak), antrean, riwayat, stok WhatsApp, dan cakupan database. Tanpa LLM.
import fs from 'node:fs';
import path from 'node:path';

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const WIB = 420 * 60000;
const hm = (ms) => new Date(ms + WIB).toISOString().slice(11, 16);
const ymd = (ms) => new Date(ms + WIB).toISOString().slice(0, 10);
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

/** Murni: kumpulan data -> markdown. */
export function renderOutreachReport({ nowMs, settings, email, wa, db }) {
  const L = []; const day = ymd(nowMs);
  L.push(`# Laporan cold reach — ${day}`, ''); // tanpa jam: sidik jari db-sync hanya berubah bila isi berubah
  L.push('## Email', '');
  const aktif = settings?.email_aktif === true;
  L.push(`- Pengiriman: **${aktif ? 'AKTIF' : 'dimatikan di Pengaturan outreach'}** · pengirim: ${cell(settings?.email_pengirim) || '-'}`);
  L.push(`- Pemanasan: ${email.startDate ? `mulai ${email.startDate}` : 'belum dimulai'} · batas hari ini: **${email.cap}** (admin: ${settings?.email_maks_per_hari ?? '-'})`);
  L.push(`- Cek harian ke owner: ${email.warmupDay === day ? '**sudah terkirim**' : 'belum (dikirim sebelum email prospek pertama)'}`);
  L.push(`- Terkirim hari ini: **${email.sentToday}** · antrean siap: **${email.ready}** · dijeda: ${email.pausedUntilMs && email.pausedUntilMs > nowMs ? 'sampai ' + hm(email.pausedUntilMs) + ' WIB' : 'tidak'}`, '');
  L.push('### Rencana kirim hari ini (slot acak, jendela 09.00–16.30 WIB)', '');
  if (email.slots.length) {
    L.push('| Jam (WIB) | Status |', '|---|---|');
    const left = Math.max(0, email.sentToday); email.slots.forEach((t, i) => L.push(`| ${hm(t)} | ${i < left ? 'sudah terkirim' : t <= nowMs ? 'jatuh tempo, menunggu giliran' : 'terjadwal'} |`));
  } else L.push(email.cap > 0 ? '_Slot belum disusun; akan disusun saat pengirim berikutnya berjalan._' : '_Tidak ada slot (batas hari ini 0 atau email belum dimulai)._');
  L.push('', '### Antrean email', '');
  if (email.queue.length) {
    L.push('| Tujuan | Bisnis | Subjek | Status |', '|---|---|---|---|');
    for (const q of email.queue.slice(-20)) L.push(`| ${cell(q.to)} | ${cell(q.nama)} | ${cell(q.subject)} | ${cell(q.status)} |`);
  } else L.push('_Antrean kosong. Agen Prospek menulis draf bila ada kandidat beralamat email di database._');
  L.push('', '### Riwayat terakhir', '');
  const hist = email.ledger.filter((e) => ['sent', 'warmup'].includes(e.type)).slice(-10).reverse();
  if (hist.length) { L.push('| Waktu (WIB) | Jenis | Tujuan | Lewat |', '|---|---|---|---|'); for (const e of hist) L.push(`| ${ymd(Date.parse(e.at))} ${hm(Date.parse(e.at))} | ${e.type === 'warmup' ? 'cek harian' : 'prospek'} | ${cell(e.to)} | ${cell(e.via ?? 'outlook')} |`); } else L.push('_Belum ada pengiriman._');
  L.push('', '## WhatsApp', '');
  L.push(`- Pengiriman: **${settings?.wa_aktif === true ? 'AKTIF' : 'dimatikan di Pengaturan outreach'}** · nomor: ${cell(settings?.wa_nomor) || '-'} · batas: ${settings?.wa_maks_per_hari ?? '-'}/hari`);
  L.push(`- Prospek siap kirim: **${wa.ready}** · total prospek tercatat: ${wa.total} · login QR: ${wa.startDate ? 'sudah, mulai ' + wa.startDate : 'belum (menunggu owner)'}`, '');
  L.push('## Database internal', '');
  L.push(`- Perusahaan: **${db.total}** · punya website: ${db.website} · punya email: **${db.email}** · punya WhatsApp/telepon: ${db.phone}`, '');
  return L.join('\n');
}

/** I/O: kumpulkan data dari berkas lokal di bawah root. */
export function buildOutreachReport(root, nowMs = Date.now()) {
  const E = path.join(root, 'workspace/marketing/email'); const C = path.join(root, 'workspace/marketing/coldreach');
  const settings = rd(path.join(root, 'workspace/marketing/outreach-settings.json'), null);
  const st = rd(path.join(E, 'state.json'), {}); const ledger = rl(path.join(E, 'ledger.jsonl')); const queue = rl(path.join(E, 'queue.jsonl'));
  const day = ymd(nowMs); const sentToday = ledger.filter((e) => e.type === 'sent' && ymd(Date.parse(e.at)) === day).length;
  const rampDays = st.startDate ? Math.floor((Date.parse(day) - Date.parse(st.startDate)) / 86400000) : null;
  const ramp = rampDays === null ? 0 : rampDays >= 21 ? 15 : rampDays >= 14 ? 12 : rampDays >= 7 ? 8 : rampDays >= 3 ? 5 : 3;
  const cap = Math.max(0, Math.min(ramp, settings?.email_maks_per_hari ?? ramp) * (st.health?.cutFactor ?? 1) | 0);
  const prospects = rl(path.join(C, 'prospects.jsonl')); const sent = new Set(rl(path.join(C, 'ledger.jsonl')).filter((e) => e.type === 'sent').map((e) => e.prospectId));
  const wst = rd(path.join(C, 'state.json'), {});
  const dbRows = rl(path.join(root, 'workspace/marketing/database/perusahaan.jsonl'));
  return renderOutreachReport({ nowMs, settings,
    email: { startDate: st.startDate ?? null, cap, warmupDay: st.warmupDay ?? null, sentToday, ready: queue.filter((q) => q.status === 'siap').length, pausedUntilMs: st.health?.pausedUntilMs ?? 0, slots: st.slotsDay === day ? (st.slots ?? []) : [], queue, ledger },
    wa: { ready: prospects.filter((p) => !sent.has(p.id)).length, total: prospects.length, startDate: wst.startDate ?? null },
    db: { total: dbRows.length, website: dbRows.filter((r) => r.website).length, email: dbRows.filter((r) => r.kontak?.email?.length).length, phone: dbRows.filter((r) => r.kontak?.telepon?.length || r.kontak?.whatsapp?.length).length } });
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = path.resolve(import.meta.dirname, '../..'); const md = buildOutreachReport(root);
  if (process.argv.includes('--write')) { const f = path.join(root, 'reports/marketing/coldreach-status.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, md); console.log('ditulis ' + path.relative(root, f)); } else console.log(md);
}
