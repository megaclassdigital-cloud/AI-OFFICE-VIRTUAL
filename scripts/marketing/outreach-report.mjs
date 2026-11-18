// outreach-report.mjs — laporan cold reach yang dibuat KODE dari berkas lokal, dikirim db-sync.mjs ke admin situs (tab "Cold reach"). Tanpa LLM.
// Fokus email: draf, siap dikirim, jadwal reach, status terkirim/belum/error, dan ISI LENGKAP tiap email (subjek + badan persis seperti yang dikirim).
import fs from 'node:fs';
import path from 'node:path';
import { composeBody } from './email-core.mjs';

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const WIB = 420 * 60000;
const hm = (ms) => new Date(ms + WIB).toISOString().slice(11, 16);
const ymd = (ms) => new Date(ms + WIB).toISOString().slice(0, 10);
const stamp = (iso) => (iso ? `${ymd(Date.parse(iso))} ${hm(Date.parse(iso))}` : '-');
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const quote = (s) => String(s ?? '').split('\n').map((l) => '> ' + l).join('\n');

/** Status baca-manusia satu item antrean. */
export function statusOf(q) {
  if (q.status === 'terkirim') return '✅ Terkirim';
  if (q.status === 'gagal-alamat') return '❌ Alamat tidak valid (pentalan)';
  if (q.lastTry && q.lastTry.hasil && q.lastTry.hasil !== 'ok') return `⚠️ Error, akan dicoba lagi (${cell(q.lastTry.hasil)})`;
  return '🕒 Siap, menunggu jadwal';
}

/** Murni: data -> markdown. */
export function renderOutreachReport({ nowMs, settings, email, wa, db }) {
  const L = []; const day = ymd(nowMs); const q = email.queue;
  const ready = q.filter((x) => x.status === 'siap'); const sentAll = q.filter((x) => x.status === 'terkirim'); const errs = ready.filter((x) => x.lastTry && x.lastTry.hasil !== 'ok');
  const aktif = settings?.email_aktif === true;
  L.push(`# Laporan cold reach — ${day}`, '');
  L.push('## Ringkasan email', '', '| Hal | Nilai |', '|---|---|');
  L.push(`| Pengiriman | **${aktif ? 'AKTIF' : 'DIMATIKAN di Pengaturan outreach'}** (pengirim ${cell(settings?.email_pengirim) || '-'}) |`);
  L.push(`| Siap dikirim | **${ready.length}** |`, `| Terkirim hari ini | **${email.sentToday}** dari batas **${email.cap}** (admin: ${settings?.email_maks_per_hari ?? '-'}) |`, `| Terkirim total | ${sentAll.length} |`);
  L.push(`| Error (akan dicoba lagi) | ${errs.length} |`, `| Draf ditolak kode | ${email.rejects.length} |`, `| Agen sedang menulis draf | ${email.writing ? 'ya' : 'tidak'} |`);
  L.push(`| Pemanasan | ${email.startDate ? 'mulai ' + email.startDate : 'belum dimulai'}${email.pausedUntilMs && email.pausedUntilMs > nowMs ? ' · DIJEDA sampai ' + hm(email.pausedUntilMs) + ' WIB' : ''} |`);
  L.push(`| Cek harian ke owner | ${email.warmupDay === day ? '✅ sudah terkirim hari ini' : '🕒 belum (dikirim sebelum email prospek pertama)'} |`, '');

  L.push('## Jadwal reach hari ini (jendela 09.00–16.30 WIB, jam diacak)', '');
  const slotsLeft = (email.slots ?? []).slice(Math.min(email.sentToday, (email.slots ?? []).length));
  const todaySent = q.filter((x) => x.status === 'terkirim' && x.sentAt && ymd(Date.parse(x.sentAt)) === day);
  if (todaySent.length || slotsLeft.length) {
    L.push('| Jam (WIB) | Tujuan | Subjek | Status |', '|---|---|---|---|');
    for (const x of todaySent) L.push(`| ${hm(Date.parse(x.sentAt))} | ${cell(x.to)} | ${cell(x.subject)} | ✅ terkirim lewat ${cell(x.via ?? 'outlook')} |`);
    slotsLeft.forEach((t, i) => { const x = ready[i]; L.push(`| ${hm(t)} | ${x ? cell(x.to) : '_(belum ada draf)_'} | ${x ? cell(x.subject) : '-'} | ${!x ? 'slot kosong: menunggu draf agen' : t <= nowMs ? 'jatuh tempo, menunggu giliran' : 'terjadwal'} |`); });
  } else L.push(email.cap > 0 ? '_Belum ada slot/email hari ini._' : '_Tidak ada jadwal (batas hari ini 0 atau email belum dimulai)._');
  L.push('');

  L.push('## Semua email', '');
  if (q.length) {
    L.push('| # | Tujuan | Bisnis | Subjek | Status | Waktu |', '|---|---|---|---|---|---|');
    [...q].reverse().slice(0, 40).forEach((x, i) => L.push(`| ${q.length - i} | ${cell(x.to)} | ${cell(x.nama)} | ${cell(x.subject)} | ${statusOf(x)} | ${x.sentAt ? 'kirim ' + stamp(x.sentAt) : 'draf ' + stamp(x.addedAt)} |`));
  } else L.push('_Belum ada draf email. Agen Prospek menulis draf bila ada kandidat beralamat email di database._');
  L.push('');

  L.push('## Isi lengkap tiap email (persis yang dikirim)', '');
  if (q.length) {
    const order = [...q].sort((a, b) => (a.status === 'siap' ? 0 : 1) - (b.status === 'siap' ? 0 : 1) || String(b.sentAt ?? b.addedAt).localeCompare(String(a.sentAt ?? a.addedAt))).slice(0, 12);
    order.forEach((x) => {
      L.push(`### ${cell(x.subject)}`, '', `- **Tujuan:** ${cell(x.to)}${x.nama ? ' (' + cell(x.nama) + ')' : ''}`, `- **Status:** ${statusOf(x)}${x.sentAt ? ' · ' + stamp(x.sentAt) + ' WIB lewat ' + cell(x.via ?? 'outlook') : ''}`);
      if (x.temuan) L.push(`- **Temuan yang dipakai agen:** ${cell(x.temuan)}`);
      if (x.lastTry && x.lastTry.hasil !== 'ok') L.push(`- **Percobaan terakhir:** ${stamp(x.lastTry.at)} WIB · ${cell(x.lastTry.hasil)}${x.lastTry.detail ? ' · ' + cell(x.lastTry.detail) : ''} (total ${x.tries ?? 1}x)`);
      L.push('', quote(composeBody(x.body, settings ?? {})), '');
    });
  } else L.push('_Belum ada._', '');

  if (email.rejects.length) {
    L.push('## Draf yang ditolak kode', '', '| Waktu | Tujuan | Subjek | Alasan |', '|---|---|---|---|');
    for (const r of email.rejects.slice(-10).reverse()) L.push(`| ${stamp(r.at)} | ${cell(r.to)} | ${cell(r.subject)} | ${cell(r.alasan)} |`);
    L.push('');
  }
  const hist = email.ledger.filter((e) => e.type === 'warmup').slice(-5).reverse();
  if (hist.length) { L.push('## Cek harian ke owner', '', '| Waktu (WIB) | Tujuan | Lewat |', '|---|---|---|'); for (const e of hist) L.push(`| ${stamp(e.at)} | ${cell(e.to)} | ${cell(e.via ?? 'outlook')} |`); L.push(''); }

  L.push('## WhatsApp', '');
  L.push(`- Pengiriman: **${settings?.wa_aktif === true ? 'AKTIF' : 'dimatikan'}** · nomor ${cell(settings?.wa_nomor) || '-'} · batas ${settings?.wa_maks_per_hari ?? '-'}/hari · prospek siap: **${wa.ready}** (total ${wa.total}) · login QR: ${wa.startDate ? 'sudah, mulai ' + wa.startDate : 'belum (menunggu owner)'}`, '');
  L.push('## Database internal', '', `- Perusahaan: **${db.total}** · punya website: ${db.website} · punya email: **${db.email}** · punya WhatsApp/telepon: ${db.phone}`, '');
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
  const cap = Math.max(0, Math.floor(Math.min(ramp, settings?.email_maks_per_hari ?? ramp) * (st.health?.cutFactor ?? 1)));
  const prospects = rl(path.join(C, 'prospects.jsonl')); const sent = new Set(rl(path.join(C, 'ledger.jsonl')).filter((e) => e.type === 'sent').map((e) => e.prospectId));
  const wst = rd(path.join(C, 'state.json'), {});
  const dbRows = rl(path.join(root, 'workspace/marketing/database/perusahaan.jsonl'));
  const orch = rd(path.join(root, 'workspace/marketing/orchestrator-state.json'), {});
  return renderOutreachReport({ nowMs, settings,
    email: { startDate: st.startDate ?? null, cap, warmupDay: st.warmupDay ?? null, sentToday, pausedUntilMs: st.health?.pausedUntilMs ?? 0, slots: st.slotsDay === day ? (st.slots ?? []) : [], queue, ledger, rejects: rl(path.join(E, 'rejects.jsonl')), writing: !!orch.emailLane?.issueId },
    wa: { ready: prospects.filter((p) => !sent.has(p.id)).length, total: prospects.length, startDate: wst.startDate ?? null },
    db: { total: dbRows.length, website: dbRows.filter((r) => r.website).length, email: dbRows.filter((r) => r.kontak?.email?.length).length, phone: dbRows.filter((r) => r.kontak?.telepon?.length || r.kontak?.whatsapp?.length).length } });
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = path.resolve(import.meta.dirname, '../..'); const md = buildOutreachReport(root);
  if (process.argv.includes('--write')) { const f = path.join(root, 'reports/marketing/coldreach-status.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, md); console.log('ditulis ' + path.relative(root, f)); } else console.log(md);
}
