// daily-model.mjs — SATU model data HARIAN untuk admin situs, ekspor XLSX/CSV/PDF, dan laporan WhatsApp (gaya ERP: tiap hari satu blok, tabel terpisah per hari).
// Sumber: ledger + antrean email, ledger + prospek WhatsApp, database perusahaan (per hari diambil), log orkestrator (aktivitas), index-requests (GSC), KPI.
// buildDays() MURNI (dites); loadDays() hanya membaca berkas. Semua jam WIB (UTC+7).
import fs from 'node:fs';
import path from 'node:path';
import { tidyText } from './daily-sheets.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OFF = 7 * 3600e3;
export const dayOf = (v) => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t + OFF).toISOString().slice(0, 10) : null; };
const hhmm = (v) => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t + OFF).toISOString().slice(11, 16) : ''; };
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const labelOf = (day) => { const d = new Date(day + 'T00:00:00Z'); return `${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const show = (n) => String(n ?? '').replace(/^62/, '0');

/** Murni: satu baris log orkestrator -> aktivitas harian terklasifikasi, atau null bila hanya bising. */
export function classifyLog(line) {
  const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (.*)$/.exec(line); if (!m) return null; const msg = m[2];
  if (/^dijeda \(PAUSED\)|^sinkron admin|^backlink:|^proses agen Marketing sisa/.test(msg)) return null;
  // Baris log yang sudah terpotong di sumbernya (panjang ~150 tanpa tanda akhir) dibuang kata terakhirnya yang putus; galat mesin lama diringkas dalam bahasa Indonesia.
  const msg0 = msg; const msgFix = /blocked \(gagal\)/.test(msg0) ? msg0.replace(/blocked \(gagal\):.*$/, 'diblokir sistem agen dan dipulihkan otomatis (galat dari mesin lama, tidak berpengaruh sekarang)') : (msg0.length >= 140 && !/[.!?)}\]"]\s*$/.test(msg0) ? msg0.replace(/\s+\S*$/, '') + ' ...' : msg0);
  const at = Date.parse(m[1]); const rule = (re, agen, aktivitas) => (re.test(msg) ? { at, agen, aktivitas, hasil: tidyText(msgFix, 200) } : null);
  return rule(/^email terkirim/, 'Prospek Email', 'Mengirim email cold reach')
    ?? rule(/^email gagal|^email cek-harian/, 'Prospek Email', 'Percobaan kirim email (gagal/cek harian)')
    ?? rule(/^draf email|^follow up dibuat/, 'Prospek Email', 'Menulis draf email')
    ?? rule(/^WhatsApp (terkirim|gagal)/, 'Prospek WhatsApp', 'Mengirim WhatsApp cold reach')
    ?? rule(/^database Maps/, 'Konsolidator Prospek', 'Mengumpulkan database perusahaan (Maps)')
    ?? rule(/^indexing/, 'SEO Specialist', 'Mengajukan indexing ke Search Console')
    ?? rule(/artikel dikirim ke admin|kirim artikel GAGAL/, 'Copywriter Artikel', 'Mengirim artikel ke admin')
    ?? rule(/^cek kotak surat/, 'Prospek Email', 'Memeriksa Item Terkirim dan balasan')
    ?? rule(/^(tulis ulang pesan WA|riset prospek)/, 'Prospek WhatsApp', 'Menulis dan meriset pesan WhatsApp')
    ?? rule(/^(audit GSC|GSC dibaca)/, 'SEO Specialist', 'Membaca dan mengaudit Search Console')
    ?? rule(/^tugas dibuat: (write|research|verify|meta|translate)-(article|topic)/, 'Tim Artikel', 'Memulai tugas artikel')
    ?? rule(/^(write|research|verify|meta|translate)-(article|topic) /, 'Tim Artikel', 'Hasil tugas artikel')
    ?? rule(/^(backlink-research|site-audit|weekly-plan|interpret-guidelines)( |:)/, 'Researcher / Manager', 'Hasil tugas mingguan dan arahan')
    ?? rule(/^tugas dibuat: (site-audit|backlink-research|weekly-plan|interpret-guidelines)/, 'Researcher / Manager', 'Memulai tugas mingguan')
    ?? rule(/^galat:/, 'Orkestrator', 'Galat jaringan (dicoba ulang otomatis)')
    ?? rule(/^laporan malam|^KPI/, 'Leads Analyst', 'Laporan dan KPI')
    ?? rule(/^jeda otomatis|^DIJEDA/, 'Orkestrator', 'Jeda/pulih otomatis')
    ?? rule(/.+/, 'Orkestrator', 'Kejadian lain');
}

/**
 * Jadwal harian (timeline): apa yang DIRENCANAKAN berjalan jam berapa dan apakah sudah terlaksana, per hari.
 * Sumber rencana = aturan yang dijaga kode (jendela WA 09:00-17:00 interval 45 menit, email jam emas ID 09:00-16:30 / EU 15:00-17:30 / US 21:00-23:30, artikel 09/15/21, indexing tiap jam maks 10/hari, Maps, audit GSC).
 * Status: selesai | berjalan | menunggu | sebagian | terlewat | libur. Murni; hari lampau dinilai penuh, hari depan 'menunggu'.
 */
export function buildAgenda(d, nowMs = Date.now(), emailPlan = null) {
  const today = dayOf(nowMs); const nowMin = d.day < today ? Infinity : d.day > today ? -1 : Math.floor(((nowMs + OFF) % 86400000) / 60000);
  const sunday = new Date(d.day + 'T00:00:00Z').getUTCDay() === 0;
  const artikel = d.aktivitas.filter((a) => a.agen === 'Copywriter Artikel' && /^artikel dikirim/.test(a.hasil)).length;
  const audit = d.aktivitas.filter((a) => /^(audit GSC|GSC dibaca)/.test(a.hasil)).length;
  const A = [
    { jam: '09:00-17:00', from: 540, to: 1020, agen: 'Prospek WhatsApp', kegiatan: 'Kirim WhatsApp cold reach (jeda 45 menit, hanya Indonesia)', done: d.ringkas.wa.terkirim, target: d.ringkas.wa.target, off: sunday },
    { jam: '09:00-16:30', from: 540, to: 990, agen: 'Prospek Email', kegiatan: 'Email jam emas Indonesia', done: d.ringkas.email.perPasar.ID },
    { jam: '15:00-17:30', from: 900, to: 1050, agen: 'Prospek Email', kegiatan: 'Email jam emas Eropa', done: d.ringkas.email.perPasar.EU },
    { jam: '21:00-23:30', from: 1260, to: 1410, agen: 'Prospek Email', kegiatan: 'Email jam emas Amerika', done: d.ringkas.email.perPasar.US },
    { jam: '09:00', from: 540, to: 660, agen: 'Copywriter Artikel', kegiatan: 'Artikel pagi (ID + EN) dikirim ke admin untuk review', done: Math.min(artikel, 1), target: 1 },
    { jam: '15:00', from: 900, to: 1020, agen: 'Copywriter Artikel', kegiatan: 'Artikel siang (ID + EN) dikirim ke admin untuk review', done: Math.max(0, Math.min(artikel - 1, 1)), target: 1 },
    { jam: '21:00', from: 1260, to: 1380, agen: 'Copywriter Artikel', kegiatan: 'Artikel malam (ID + EN) dikirim ke admin untuk review', done: Math.max(0, Math.min(artikel - 2, 1)), target: 1 },
    { jam: '09:00-22:00', from: 540, to: 1320, agen: 'SEO Specialist', kegiatan: 'Ajukan indexing ke Search Console (tiap jam, batas Google 10 per hari)', done: d.ringkas.indexing.diajukan, target: 10 },
    { jam: '09:00-22:00', from: 540, to: 1320, agen: 'SEO Specialist', kegiatan: 'Audit Search Console harian (indexing, sitemap, tautan, pesan)', done: audit, target: 1 },
    { jam: '09:00-22:00', from: 540, to: 1320, agen: 'Konsolidator Prospek', kegiatan: 'Kumpulkan database perusahaan baru (Maps)', done: d.ringkas.database.baru },
  ];
  const rows = A.map((a) => {
    const hasTarget = Number.isFinite(a.target) && a.target > 0; let status;
    if (a.off) status = 'libur';
    else if (hasTarget ? a.done >= a.target : (a.done > 0 && nowMin > a.to)) status = 'selesai';
    else if (nowMin < a.from) status = 'menunggu';
    else if (nowMin <= a.to) status = 'berjalan';
    else status = a.done > 0 ? 'sebagian' : 'terlewat';
    return { jam: a.jam, agen: a.agen, kegiatan: a.kegiatan, status, capaian: a.off ? 'hari libur' : hasTarget ? `${a.done} / ${a.target}` : String(a.done ?? 0) };
  });
  // Slot kirim email yang SUDAH diundi kode untuk hari itu (jam persis). Slot ke-k dianggap terlaksana bila email terkirim hari itu > k.
  if (emailPlan?.day === d.day && Array.isArray(emailPlan.slots)) {
    const sent = d.ringkas.email.terkirim; const mk = emailPlan.markets ?? [];
    emailPlan.slots.forEach((t, k) => {
      const slotMin = Math.floor(((t + OFF) % 86400000) / 60000); const done = sent > k;
      const status = done ? 'selesai' : nowMin < slotMin ? 'menunggu' : nowMin <= slotMin + 30 ? 'berjalan' : (nowMin === Infinity ? 'terlewat' : 'tertunda');
      rows.push({ jam: hhmm(t), agen: 'Prospek Email', kegiatan: `Slot kirim email ${k + 1} (${String(mk[k] ?? 'id').toUpperCase()}), jam diundi kode`, status, capaian: done ? 'terkirim' : '-' });
    });
  }
  return rows;
}

/** Murni: model harian. Semua masukan opsional; hari tanpa data tetap muncul bila termasuk jendela `days` terakhir. */
export function buildDays({ companies = [], emailLedger = [], emailQueue = [], waLedger = [], waProspects = [], logLines = [], indexRequests = {}, kpis = [], caps = {}, emailPlan = null, nowMs = Date.now(), keep = 30 } = {}) {
  const today = dayOf(nowMs); const days = new Map();
  const get = (d) => { if (!d) return null; if (!days.has(d)) days.set(d, { day: d, label: labelOf(d), email: [], wa: [], database: [], aktivitas: [], gsc: { indexing: [] }, ringkas: {} }); return days.get(d); };
  for (let i = 0; i < keep; i++) get(dayOf(nowMs - i * 86400000));
  const qBy = new Map(emailQueue.map((q) => [String(q.to).toLowerCase(), q]));
  for (const e of emailLedger) {
    if (!['sent', 'fail'].includes(e.type)) continue; const d = get(dayOf(e.at)); if (!d) continue; const q = qBy.get(String(e.to).toLowerCase()) ?? {};
    d.email.push({ jam: hhmm(e.at), pasar: (e.market ?? q.market ?? 'id').toUpperCase(), nama: q.nama ?? '', tujuan: e.to, subjek: q.subject ?? '', tahap: q.tahap === 2 ? 'follow up' : 'pertama',
      status: e.type === 'sent' ? (q.replied ? 'Dibalas' : 'Terkirim') : 'GAGAL', keterangan: e.type === 'sent' ? (q.verifiedAt ? 'terbukti di Item Terkirim' : 'menunggu verifikasi kotak surat') : `${e.hasil ?? ''} ${e.detail ?? ''}`.trim() });
  }
  for (const q of emailQueue) if (q.replied && q.repliedAt) { const d = get(dayOf(q.repliedAt)); if (d) d.email.push({ jam: hhmm(q.repliedAt), pasar: (q.market ?? 'id').toUpperCase(), nama: q.nama ?? '', tujuan: q.to, subjek: q.subject ?? '', tahap: 'balasan', status: 'BALASAN MASUK', keterangan: q.replyNote ?? '' }); }
  const pBy = new Map(waProspects.map((p) => [p.id, p]));
  for (const e of waLedger) {
    if (!['sent', 'fail', 'reply', 'hot', 'optout'].includes(e.type)) continue; const d = get(dayOf(e.at)); if (!d) continue; const p = pBy.get(e.prospectId) ?? {};
    const st = { sent: 'Terkirim', fail: 'GAGAL', reply: 'BALASAN MASUK', hot: 'PROSPEK PANAS', optout: 'Minta berhenti' }[e.type];
    d.wa.push({ jam: hhmm(e.at), nama: p.nama ?? '', tujuan: show(e.wa ?? p.wa), status: st, keterangan: e.type === 'fail' ? String(e.detail ?? '') : String(p.pesanTerkirim ?? '').slice(0, 140) });
  }
  for (const c of companies) {
    const d = get(dayOf(c.diambil_at)); if (!d) continue;
    d.database.push({ jam: hhmm(c.diambil_at), pasar: (c.pasar ?? 'id').toUpperCase(), nama: c.nama, kategori: c.kategori ?? '', kota: c.kota ?? '', website: c.website ?? '', whatsapp: (c.whatsapp ?? []).map(show).join('; '), email: (c.email ?? []).join('; '), telepon: (c.telepon ?? []).join('; ') });
  }
  for (const l of logLines) { const a = classifyLog(l); if (!a) continue; const d = get(dayOf(a.at)); if (d) d.aktivitas.push({ jam: hhmm(a.at), agen: a.agen, aktivitas: a.aktivitas, hasil: a.hasil }); }
  for (const [url, r] of Object.entries(indexRequests.requests ?? indexRequests)) { if (!r?.at) continue; const d = get(dayOf(r.at)); if (d) d.gsc.indexing.push({ jam: hhmm(r.at), url, hasil: r.ok ? (r.note || 'diajukan') : `GAGAL: ${r.note ?? ''}` }); }
  const out = [...days.values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, keep);
  for (const d of out) {
    for (const k of ['email', 'wa', 'database', 'aktivitas']) d[k].sort((a, b) => a.jam.localeCompare(b.jam));
    d.gsc.indexing.sort((a, b) => a.jam.localeCompare(b.jam));
    const cnt = (rows, st) => rows.filter((r) => r.status === st).length;
    const ep = (m) => d.email.filter((r) => r.pasar === m && r.status !== 'BALASAN MASUK');
    d.ringkas = {
      email: { terkirim: cnt(d.email, 'Terkirim') + cnt(d.email, 'Dibalas'), gagal: cnt(d.email, 'GAGAL'), balasan: cnt(d.email, 'BALASAN MASUK'), target: caps.email?.[d.day] ?? null, perPasar: { ID: ep('ID').length, EU: ep('EU').length, US: ep('US').length } },
      wa: { terkirim: cnt(d.wa, 'Terkirim'), gagal: cnt(d.wa, 'GAGAL'), balasan: cnt(d.wa, 'BALASAN MASUK'), panas: cnt(d.wa, 'PROSPEK PANAS'), target: caps.wa?.[d.day] ?? null },
      database: { baru: d.database.length, punyaEmail: d.database.filter((r) => r.email).length, punyaWa: d.database.filter((r) => r.whatsapp).length, ID: d.database.filter((r) => r.pasar === 'ID').length, EU: d.database.filter((r) => r.pasar === 'EU').length, US: d.database.filter((r) => r.pasar === 'US').length },
      indexing: { diajukan: d.gsc.indexing.filter((r) => !/^GAGAL/.test(r.hasil)).length, gagal: d.gsc.indexing.filter((r) => /^GAGAL/.test(r.hasil)).length },
      aktivitas: d.aktivitas.length,
    };
    const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : null);
    d.ringkas.email.pctTarget = pct(d.ringkas.email.terkirim, d.ringkas.email.target); d.ringkas.wa.pctTarget = pct(d.ringkas.wa.terkirim, d.ringkas.wa.target);
    d.jadwal = buildAgenda(d, nowMs, emailPlan);
  }
  // KPI: hanya hari terbaru (angka berjalan); hari lampau mempertahankan angka terakhir yang tersinkron (diatur db-sync).
  const latest = out.find((d) => d.day === today) ?? out[0];
  if (latest) { latest.kpi = kpis.map((k) => ({ id: k.id, label: k.label, periode: k.periodLabel, nilai: k.value, target: k.target, pct: k.pct ?? (k.target ? Math.min(100, Math.round(((k.value ?? 0) / k.target) * 100)) : 0), status: k.status })); latest.kpiPct = latest.kpi.length ? Math.round(latest.kpi.reduce((a, k) => a + Math.min(100, k.pct ?? 0), 0) / latest.kpi.length) : null; }
  return out;
}

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split(String.fromCharCode(10)).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
export async function loadDays(nowMs = Date.now(), keep = 30) {
  const W = path.join(ROOT, 'workspace/marketing');
  const { effectiveCap } = await import('./email-core.mjs'); const { dailyCap } = await import('./coldreach-core.mjs');
  const st = rd(path.join(W, 'email/state.json'), {}); const settings = rd(path.join(W, 'outreach-settings.json'), null); const wcfg = rd(path.join(ROOT, 'divisions/marketing/coldreach.json'), {});
  const caps = { email: {}, wa: {} };
  for (let i = 0; i < keep; i++) { const t = nowMs - i * 86400000; const d = dayOf(t); caps.email[d] = effectiveCap({ startDate: st.startDate, nowMs: t, settings, state: { cutFactor: 1 } }); caps.wa[d] = settings && settings.wa_aktif ? Math.min(dailyCap(wcfg, t), settings.wa_maks_per_hari ?? 99) : dailyCap(wcfg, t); }
  let logLines = []; try { logLines = fs.readFileSync(path.join(ROOT, 'reports/marketing-orchestrator.log'), 'utf8').split(String.fromCharCode(10)); } catch { /* tanpa log */ }
  const companies = rl(path.join(W, 'database/perusahaan.jsonl')).map((c) => ({ nama: c.nama, kategori: c.kategori, kota: c.kota, website: c.website, pasar: c.pasar ?? 'id', whatsapp: c.kontak?.whatsapp ?? [], email: c.kontak?.email ?? [], telepon: c.kontak?.telepon ?? [], diambil_at: c.diambil }));
  return buildDays({ companies, emailLedger: rl(path.join(W, 'email/ledger.jsonl')), emailQueue: rl(path.join(W, 'email/queue.jsonl')), waLedger: rl(path.join(W, 'coldreach/ledger.jsonl')), waProspects: rl(path.join(W, 'coldreach/prospects.jsonl')),
    logLines, indexRequests: rd(path.join(W, 'seo/index-requests.json'), {}), kpis: rd(path.join(W, 'kpi/kpi-latest.json'), {}).kpis ?? [], caps, emailPlan: { day: st.slotsDay, slots: st.slots ?? [], markets: st.slotMarkets ?? [] }, nowMs, keep });
}
