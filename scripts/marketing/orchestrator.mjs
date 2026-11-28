// Penggerak Marketing (artikel). Satu tugas dalam satu waktu; giliran diputuskan kode (orchestrator-core.mjs).
// Jalan: node scripts/marketing/orchestrator.mjs [--once]. Jeda: buat berkas workspace/marketing/PAUSED. Status: workspace/marketing/orchestrator-state.json
// Artikel hanya dikirim sebagai "review"; yang menyetujui dan menerbitkan adalah database (supabase/marketing-auto-approval.sql di repo situs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { META_RE } from './enrich.mjs';
import { decideNext, TASKS, applyResult, applyPush, TOPIK_RE, DRAF_RE, VERIF_RE, TRANS_RE, renderGuidelines, parseReplies, providerFailure, PROVIDER_WAIT_MS, countOpen } from './orchestrator-core.mjs';
import { readGuidelines, saveReply } from './guidelines.mjs';
import { writeReport as writeColdReport } from './coldreach-report.mjs';
import { dayKey } from './coldreach-core.mjs';
import { tickEmailLane } from './email-lane.mjs';
import { withActivity } from './activity.mjs';
import { checkSources } from './report-check.mjs';
import { tickLane, KOTA, KATEGORI } from './coldreach-lane.mjs';
import { mapsMarketAt, foreignQuery } from './markets.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const API = process.env.PAPERCLIP_API || 'http://127.0.0.1:3177/api';
const COMPANY = '0a1d8ccd-9596-40fa-acc4-3a4593ee1954';
const DIR = path.join(ROOT, 'workspace/marketing');
const STATE = path.join(DIR, 'orchestrator-state.json');
const LOG = path.join(ROOT, 'reports/marketing-orchestrator.log');
const TICK_MS = 3 * 60_000;
fs.mkdirSync(path.join(DIR, 'articles'), { recursive: true });

const log = (m) => { const l = `${new Date().toISOString()} ${m}\n`; try { fs.appendFileSync(LOG, l); } catch {} process.stdout.write(l); };
const load = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } };
const save = (s) => { fs.writeFileSync(STATE + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(STATE + '.tmp', STATE); };
const j = async (p, init) => {
  const r = await fetch(API + p, { ...init, signal: AbortSignal.timeout(90_000), headers: { 'content-type': 'application/json' }, body: init?.body ? Buffer.from(JSON.stringify(init.body)) : undefined });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${p}`);
  return r.json();
};

// Paperclip mengakui pembatalan run tetapi proses claude-nya bisa tetap hidup (kebocoran RAM di laptop 8 GB). Kode menghentikan HANYA proses agen company
// Marketing (jalur claude-code milik repo ini + id company) yang sudah berumur > 50 menit, lebih lama dari batas run (25 menit) dan batas macet (45 menit).
function reapStrayRuns() {
  const ps = `$m = '${COMPANY}'; Get-CimInstance Win32_Process -Filter "Name='claude.exe'" | Where-Object { $_.CommandLine -like '*npm-global*claude-code*' -and $_.CommandLine -like "*$m*" } | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p -and ((Get-Date) - $p.StartTime).TotalMinutes -gt 50) { Stop-Process -Id $_.ProcessId -Force; "$($_.ProcessId)" } }`;
  try {
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    const killed = String(r.stdout || '').trim().split(/\s+/).filter(Boolean);
    if (killed.length) log(`proses agen Marketing sisa dihentikan (umur > 50 menit): ${killed.join(', ')}`);
  } catch { /* pembersihan opsional */ }
}

async function tick() {
  const pausedFile = path.join(DIR, 'PAUSED');
  if (fs.existsSync(pausedFile)) {
    // Jeda OTOMATIS (bukan buatan owner) pulih sendiri setelah 30 menit, maksimal 3 kali per hari, agar divisi tidak mati berjam-jam karena satu tugas gagal format.
    // Jeda manual (isi berkas bukan "otomatis: ...") tidak pernah dipulihkan kode.
    try {
      const auto = /^otomatis:/.test(fs.readFileSync(pausedFile, 'utf8'));
      const ageMin = (Date.now() - fs.statSync(pausedFile).mtimeMs) / 60000;
      const s0 = load(); const dk = dayKey(Date.now(), 420);
      const used = s0.autoResumeDay === dk ? s0.autoResumes ?? 0 : 0;
      if (auto && ageMin >= 30 && used < 3) {
        fs.unlinkSync(pausedFile);
        save({ ...s0, failures: 1, current: null, autoResumeDay: dk, autoResumes: used + 1 });
        log(`jeda otomatis dipulihkan (ke-${used + 1} hari ini); kegagalan dihitung ulang dari 1`);
      } else return log('dijeda (PAUSED)');
    } catch { return log('dijeda (PAUSED)'); }
  }
  let st = load();
  const now = new Date();
  reapStrayRuns();
  // Laporan malam cold reach (KODE, bukan LLM): sekali per hari setelah jam 21:00 WIB, dari ledger.
  try {
    const wibHour = new Date(now.getTime() + 420 * 60000).getUTCHours(); const today = dayKey(now.getTime(), 420);
    if (wibHour >= 21 && st.lastColdReport !== today) { const r = writeColdReport(now.getTime()); st.lastColdReport = today; save(st); log(`laporan malam cold reach ditulis: ${path.relative(ROOT, r.out)} (terkirim ${r.summary.today.sent}, panas ${r.summary.today.hot})`); }
  } catch (e) { log('laporan malam gagal: ' + e.message); }
  // Data Google Search Console (KODE, browser GSC khusus): sekali per hari mulai 07:00 WIB; hasil dibaca agen audit SEO. Gagal login = tercatat di gsc-latest.json, tidak menghentikan apa pun.
  try {
    const wibHour = new Date(now.getTime() + 420 * 60000).getUTCHours(); const today = dayKey(now.getTime(), 420);
    if (wibHour >= 7 && st.lastGsc !== today && os.freemem() / 1048576 >= 700) {
      st.lastGsc = today; save(st);
      const r = withActivity(ROOT, 'Leads Analyst', 'Membaca Google Search Console', () => spawnSync(process.execPath, ['scripts/marketing/gsc.mjs', 'fetch'], { cwd: ROOT, encoding: 'utf8', timeout: 150_000 }));
      let o = {}; try { o = JSON.parse(r.stdout || '{}'); } catch { /* keluaran tak terbaca */ }
      log(o.ok ? `GSC dibaca: ${o.totals?.clicks ?? '?'} klik, ${o.totals?.impressions ?? '?'} tayangan (28 hari)` : `GSC belum terbaca: ${o.note ?? o.galat ?? 'tidak ada keluaran'}`);
    }
  } catch (e) { log('GSC galat: ' + e.message); }
  // Database perusahaan internal (KODE: Maps + situs perusahaan, tanpa LLM): maks 2 kueri/hari, 07:00-23:00 WIB, RAM cukup. Berhenti sendiri bila captcha/jatah habis (lihat maps-scrape.mjs).
  try {
    const wibHour = new Date(now.getTime() + 420 * 60000).getUTCHours(); const today = dayKey(now.getTime(), 420);
    if (st.mapsDay !== today) { st.mapsDay = today; st.mapsToday = 0; st.mapsBlocked = false; }
    if (wibHour >= 7 && wibHour < 23 && !st.mapsBlocked && (st.mapsToday ?? 0) < 6 && (!st.mapsLastMs || now.getTime() - st.mapsLastMs > 75 * 60e3) && os.freemem() / 1048576 >= 700) {
      const pasar = mapsMarketAt(now.getTime()); const key = pasar === 'id' ? 'mapsRuns' : 'mapsRuns_' + pasar; const n = st[key] ?? 0;
      const kueri = pasar === 'id' ? `${KATEGORI[n % KATEGORI.length]} di ${KOTA[Math.floor(n / KATEGORI.length) % KOTA.length]}` : foreignQuery(pasar, n);
      st[key] = n + 1; st.mapsToday = (st.mapsToday ?? 0) + 1; st.mapsLastMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'Konsolidator Prospek', `Mengumpulkan database Maps: ${kueri}`, () => spawnSync(process.execPath, ['scripts/marketing/maps-scrape.mjs', 'search', kueri, '--max', '20', ...(pasar === 'id' ? [] : ['--pasar', pasar])], { cwd: ROOT, encoding: 'utf8', timeout: 600_000 }));
      let o = {}; try { o = JSON.parse(r.stdout || '{}'); } catch { /* keluaran tak terbaca */ }
      if (o.diblokir) { st.mapsBlocked = true; save(st); }
      log(`database Maps "${kueri}": ${o.tersimpan ?? '?'} tersimpan${o.diblokir ? ' (DIBLOKIR, berhenti hari ini)' : ''}${o.catatan ? ' - ' + o.catatan : ''}${o.galat ? ' - ' + o.galat : ''}`);
    }
  } catch (e) { log('database Maps galat: ' + e.message); }
  // Pengirim email Outlook (KODE): hanya jalan bila sudah login OAuth; aturan adaptif, jendela, dan tombol admin ditegakkan di email-send.mjs. Maksimal satu email per tick.
  try {
    if (fs.existsSync(path.join(DIR, 'email', 'token.json')) || fs.existsSync(path.join(DIR, 'email', 'state.json'))) {
      const r = withActivity(ROOT, 'Prospek Email Luar Negeri', 'Memeriksa jadwal dan mengirim email', () => spawnSync(process.execPath, ['scripts/marketing/email-send.mjs', 'send-due'], { cwd: ROOT, encoding: 'utf8', timeout: 420_000 })); // Outlook web bisa 3 menit (halaman lambat + verifikasi Item Terkirim); timeout pendek memotong di tengah dan meninggalkan Draf
      let o = {}; try { o = JSON.parse(r.stdout || '{}'); } catch { /* keluaran tak terbaca */ }
      if (o.terkirim) log('email terkirim (1)'); else if (/^cek-harian/.test(o.kode ?? '')) log(`email ${o.kode}${o.detail ? ': ' + String(o.detail).slice(0, 120) : ''}`); else if (o.hasil && o.hasil !== 'ok') log(`email gagal: ${o.hasil} ${String(o.detail ?? '').slice(0, 120)}`);
    }
  } catch (e) { log('pengirim email galat: ' + e.message); }
  // Pengirim WhatsApp cold reach Indonesia (KODE) lewat jembatan JARVIS: gerbang jendela, batas harian bertahap, jeda 45 menit + acak, rem 3 gagal beruntun ada di wa-send.mjs. Maksimal satu pesan per tick.
  try {
    const r = withActivity(ROOT, 'Prospek Maps dan WhatsApp', 'Memeriksa jadwal dan mengirim WhatsApp', () => spawnSync(process.execPath, ['scripts/marketing/wa-send.mjs', 'send-due'], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }));
    let o = {}; try { o = JSON.parse(r.stdout || '{}'); } catch { /* keluaran tak terbaca */ }
    if (o.terkirim) log(`WhatsApp terkirim: ${o.prospek}`); else if (o.galat) log(`WhatsApp gagal: ${String(o.galat).slice(0, 140)}`);
  } catch (e) { log('pengirim WhatsApp galat: ' + e.message); }
  // Cek kotak surat Outlook (KODE): bukti surat ada di Item Terkirim + deteksi balasan; dasar status "terbukti" di admin dan follow up. Tiap 3 jam, hanya bila ada email terkirim yang belum dibalas dan RAM longgar.
  try {
    const qf = path.join(DIR, 'email', 'queue.jsonl'); const hourWib = new Date(now.getTime() + 420 * 60e3).getUTCHours();
    const pending = fs.existsSync(qf) && fs.readFileSync(qf, 'utf8').split('\n').filter(Boolean).some((l) => { try { const q = JSON.parse(l); return q.status === 'terkirim' && !q.replied && now.getTime() - Date.parse(q.sentAt) < 14 * 86400e3; } catch { return false; } });
    if (pending && hourWib >= 6 && hourWib < 21 && os.freemem() / 1048576 >= 900 && (!st.lastReconcileMs || now.getTime() - st.lastReconcileMs > 3 * 3600e3)) {
      st.lastReconcileMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'Prospek Email Luar Negeri', 'Memeriksa kotak surat Outlook', () => spawnSync(process.execPath, ['scripts/marketing/email-send.mjs', 'reconcile'], { cwd: ROOT, encoding: 'utf8', timeout: 400_000 }));
      let o = {}; try { o = JSON.parse(r.stdout || '{}'); } catch { /* keluaran tak terbaca */ }
      log(o.ok ? `cek kotak surat: ${o.dicek ?? 0} dicek, ${o.terbukti ?? 0} terbukti terkirim, ${o.balasanBaru ?? 0} balasan baru` : `cek kotak surat gagal: ${String(o.detail ?? r.stderr ?? '').slice(0, 120)}`);
    }
  } catch (e) { log('cek kotak surat galat: ' + e.message); }
  // Sinkron ke admin situs (perusahaan baru, laporan, dan pengaturan outreach dari admin): tiap 10 menit, KODE, tanpa LLM.
  try {
    if (!st.lastSyncMs || now.getTime() - st.lastSyncMs > 10 * 60e3) {
      st.lastSyncMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'Marketing Manager', 'Menyinkronkan laporan ke admin situs', () => spawnSync(process.execPath, ['scripts/marketing/db-sync.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 90_000 }));
      if (r.status !== 0) log('sinkron admin gagal: ' + String(r.stderr || r.stdout || '').trim().split('\n')[0].slice(0, 160));
      else if (/baru: [1-9]|laporan berubah: [a-z]/.test(r.stdout)) log('sinkron admin: ' + r.stdout.trim().split('\n')[0]);
    }
  } catch (e) { log('sinkron admin galat: ' + e.message); }
  // KPI lead dan traffic (target naik otomatis): tiap 30 menit, KODE tanpa LLM; hasilnya ikut dikirim ke admin situs oleh db-sync.
  try {
    if (!st.lastKpiMs || now.getTime() - st.lastKpiMs > 30 * 60e3) {
      st.lastKpiMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'Leads Analyst', 'Menghitung KPI lead dan traffic', () => spawnSync(process.execPath, ['scripts/marketing/kpi.mjs', 'tick'], { cwd: ROOT, encoding: 'utf8', timeout: 90_000 }));
      if (r.status !== 0) log('KPI gagal: ' + String(r.stderr || '').trim().split('\n')[0].slice(0, 160));
      else if (/"raises": \[\s*\{/.test(r.stdout || '') && !st.kpiRaiseLogged) { st.kpiRaiseLogged = true; save(st); log('KPI: ada target yang naik otomatis (lihat tab KPI di admin)'); }
    }
  } catch (e) { log('KPI galat: ' + e.message); }
  // Indexing: ajukan URL baru/berubah (artikel baru terbit, halaman diperbarui) ke Search Console, tiap 1 jam (agresif: artikel baru terbit langsung diajukan, ID dan EN); kuota harian 10 dijaga kode.
  try {
    if ((!st.lastIndexMs || now.getTime() - st.lastIndexMs > 60 * 60e3) && os.freemem() / 1048576 > 700) {
      st.lastIndexMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'SEO Specialist', 'Mengajukan indexing ke Search Console', () => spawnSync(process.execPath, ['scripts/marketing/index-request.mjs', 'run', '--max', '4'], { cwd: ROOT, encoding: 'utf8', timeout: 1_200_000 })); // tiap URL ~2,5 menit; 4 per tick agar orkestrator tidak tertahan lama
      const n = (String(r.stdout || '').match(/"ok": true/g) ?? []).length;
      if (n) log(`indexing: ${n} URL diajukan ke Search Console`);
      else if (r.error?.code === 'ETIMEDOUT') log('indexing: dipotong batas waktu (hasil per URL tetap tercatat di index-requests.json)');
      else if (r.status !== 0) log('indexing gagal: ' + String(r.stderr || r.stdout || '').trim().split('\n')[0].slice(0, 160));
    }
  } catch (e) { log('indexing galat: ' + e.message); }
  // Audit Search Console menyeluruh (indexing, sitemap, tautan, crawl, CWV, pesan, performa per negara/perangkat): sekali sehari, lewat browser; temuan ke reports/seo.
  try {
    if ((!st.lastGscAuditMs || now.getTime() - st.lastGscAuditMs > 24 * 3600e3) && os.freemem() / 1048576 > 700) {
      st.lastGscAuditMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'SEO Specialist', 'Mengaudit Search Console (semua aspek)', () => spawnSync(process.execPath, ['scripts/marketing/gsc-audit.mjs', 'run'], { cwd: ROOT, encoding: 'utf8', timeout: 900_000 }));
      if (r.status !== 0) log('audit GSC gagal: ' + String(r.stderr || r.stdout || '').trim().split('\n')[0].slice(0, 160));
      else log('audit GSC: ' + String(r.stdout || '').replace(/\s+/g, ' ').slice(0, 160));
      // Fakta HTML halaman yang ditolak indeks (kode, tanpa LLM) untuk dianalisis agen pada tugas site-audit.
      if (r.status === 0) spawnSync(process.execPath, ['scripts/marketing/page-diagnosis.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 240_000 });
      // Riwayat bulanan (kapan dan di mana traffic turun; merek vs non-merek): seminggu sekali, browser tampil.
      if (r.status === 0 && (!st.lastGscHistoryMs || now.getTime() - st.lastGscHistoryMs > 7 * 24 * 3600e3)) {
        st.lastGscHistoryMs = now.getTime(); save(st);
        withActivity(ROOT, 'SEO Specialist', 'Membandingkan riwayat performa Search Console', () => spawnSync(process.execPath, ['scripts/marketing/gsc-history.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 600_000 }));
      }
    }
  } catch (e) { log('audit GSC galat: ' + e.message); }
  // Pemeriksa backlink aktif (KODE, tanpa browser dan tanpa LLM): tiap 12 jam memastikan tiap backlink masih tertaut; yang hilang dicatat.
  try {
    if (!st.lastBacklinkCheckMs || now.getTime() - st.lastBacklinkCheckMs > 12 * 3600e3) {
      st.lastBacklinkCheckMs = now.getTime(); save(st);
      const r = spawnSync(process.execPath, ['scripts/marketing/backlinks.mjs', 'check'], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
      log('backlink: ' + (r.status === 0 ? String(r.stdout || '').replace(/\s+/g, ' ').slice(0, 160) : 'gagal ' + String(r.stderr || '').trim().split('\n')[0].slice(0, 120)));
    }
  } catch (e) { log('backlink galat: ' + e.message); }
  // Laporan XLSX+PDF ke WhatsApp tujuan yang diatur admin (harian pada jam yang diatur, atau tombol "Kirim sekarang"): tiap 10 menit, hanya bila jatuh tempo dan RAM cukup.
  try {
    if ((!st.lastReportMs || now.getTime() - st.lastReportMs > 10 * 60e3) && os.freemem() / 1048576 > 600) {
      st.lastReportMs = now.getTime(); save(st);
      const r = withActivity(ROOT, 'Marketing Manager', 'Mengirim laporan ke WhatsApp', () => spawnSync(process.execPath, ['scripts/marketing/report-export.mjs', 'tick'], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 }));
      if (/"tugas": "(harian|permintaan)"/.test(r.stdout || '')) log('laporan WhatsApp: ' + String(r.stdout).replace(/\s+/g, ' ').slice(0, 200));
      else if (r.status !== 0) log('laporan WhatsApp gagal: ' + String(r.stderr || '').trim().split('\n')[0].slice(0, 160));
    }
  } catch (e) { log('laporan WhatsApp galat: ' + e.message); }
  // Jalur cold reach (riset prospek) berjalan terpisah dari antrean artikel; galatnya tidak boleh menghentikan artikel.
  try {
    const lane = await tickLane({ j, company: COMPANY, dir: path.join(DIR, 'coldreach'), log, freeMemMB: os.freemem() / 1048576, now, state: st.coldreach ?? {} });
    if (JSON.stringify(lane) !== JSON.stringify(st.coldreach ?? {})) { st.coldreach = lane; save(st); }
  } catch (e) { log('jalur cold reach galat: ' + e.message); }
  // Jalur draf cold email (agen menulis, kode memvalidasi dan mengantrekan); hanya jalan bila email diaktifkan di pengaturan admin.
  try {
    let settings = null; try { settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'workspace/marketing/outreach-settings.json'), 'utf8')); } catch { /* belum tersinkron */ }
    const el = await tickEmailLane({ j, company: COMPANY, root: ROOT, log, freeMemMB: os.freemem() / 1048576, now, state: st.emailLane ?? {}, settings });
    if (JSON.stringify(el) !== JSON.stringify(st.emailLane ?? {})) { st.emailLane = el; save(st); }
  } catch (e) { log('jalur draf email galat: ' + e.message); }
  if (st.current) {
    const iss = await j(`/issues/${st.current.issueId}`);
    if (!['done', 'cancelled', 'blocked'].includes(iss.status)) {
      // Pengaman macet: run agen yang melewati batas (timeout adapter 25 menit) tapi tak kunjung selesai dibatalkan KODE agar antrean tidak mati.
      const ageMin = (now - new Date(st.current.at)) / 60000;
      // Hasil sudah dilaporkan di komentar tetapi agen lupa menutup tugas: kode yang menutup, jangan menunggu timeout.
      const early = { 'research-topic': TOPIK_RE, 'write-article': DRAF_RE, 'verify-article': VERIF_RE, 'meta-article': META_RE, 'translate-article': TRANS_RE }[st.current.task];
      let reported = false;
      if (early && ageMin >= 1) {
        const c0 = await j(`/issues/${st.current.issueId}/comments`).catch(() => []);
        reported = c0.some((x) => early.test(String(x.body)));
        if (reported) await j(`/issues/${st.current.issueId}`, { method: 'PATCH', body: { status: 'done' } }).catch(() => {});
      }
      if (!reported) {
        if (ageMin < 45) return;
        await j(`/issues/${st.current.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
        log(`${st.current.task} macet ${Math.round(ageMin)} menit: dibatalkan kode, antrean dilanjutkan`);
        st.failures = (st.failures ?? 0) + 1; st.current = null; save(st);
        return;
      }
    }
    const cs = await j(`/issues/${st.current.issueId}/comments`).catch(() => []);
    const bodies = cs.map((x) => String(x.body)).reverse(); // terbaru dulu
    const marker = { 'research-topic': TOPIK_RE, 'write-article': DRAF_RE, 'verify-article': VERIF_RE, 'meta-article': META_RE, 'translate-article': TRANS_RE }[st.current.task];
    // Hasil sah bila penanda ada di komentar mana pun (agen kadang lupa menandai done; Paperclip lalu memblokir). Kode, bukan status, yang menentukan.
    let hit = marker ? bodies.find((b) => marker.test(b)) : null;
    let body = hit ?? bodies[0] ?? '';
    let ok = marker ? !!hit : iss.status === 'done' && !/ACP startup|Adapter execution timeout/i.test(body);
    if (st.current.task === 'competitor-research') {
      // Penanda saja tidak cukup: kode membuka tautannya. Laporan tanpa sumber nyata dihitung gagal dan berkasnya disingkirkan.
      const rel = bodies.map((b) => /KOMPETITOR:[*_`]*\s*(workspace\/marketing\/seo\/[\w.-]+\.md)/i.exec(b)?.[1]).find(Boolean);
      const abs = rel ? path.join(ROOT, rel) : null;
      const r = abs && fs.existsSync(abs) ? await checkSources(fs.readFileSync(abs, 'utf8')) : { ok: false, reason: 'berkas laporan tidak ada' };
      if (!r.ok) { ok = false; body = `laporan kompetitor ditolak: ${r.reason}`; if (abs && fs.existsSync(abs)) fs.renameSync(abs, abs.replace(/\.md$/, '.ditolak.md')); }
      else { ok = true; body = `KOMPETITOR: ${rel}`; }
    }
    if (st.current.task === 'interpret-guidelines') {
      // Kode menyimpan tafsiran, tetapi hanya untuk id yang memang diminta; owner tetap harus mengonfirmasi sebelum berlaku.
      const wanted = new Set(st.current.ids ?? []);
      const seen = new Set(); // bodies terbaru dulu: hanya satu balasan per arahan (yang terbaru), supaya owner tidak menerima dobel
      const found = bodies.flatMap((b) => parseReplies(b)).filter((x) => wanted.has(x.id) && !seen.has(x.id) && seen.add(x.id));
      let saved = 0;
      for (const x of found) if (await saveReply(x)) saved++;
      ok = saved > 0; body = `${saved}/${wanted.size} balasan arahan terkirim ke owner`;
    }
    if (!ok && providerFailure(await j(`/companies/${COMPANY}/heartbeat-runs?limit=40`).catch(() => []), st.current.issueId)) {
      log(`${st.current.task} tertunda: model penyedia sedang limit/galat; menunggu failover, tidak dihitung sebagai kegagalan`);
      if (iss.status !== 'done') await j(`/issues/${st.current.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
      st.current = null; st.providerWaitUntil = now.getTime() + PROVIDER_WAIT_MS; return save(st);
    }
    st = ok ? applyResult(st, st.current.task, { now }, body) : ['meta-article', 'translate-article', 'competitor-research'].includes(st.current.task) ? applyResult(st, st.current.task, { now }, '') : { ...st, failures: (st.failures ?? 0) + 1 }; // meta/terjemahan gagal format = kegagalan lunak (ada cadangan di applyResult), tidak memicu jeda otomatis
    log(`${st.current.task} ${iss.status}${ok ? '' : ' (gagal)'}: ${body.slice(0, 120).replace(/\s+/g, ' ')}`);
    if (iss.status !== 'done') await j(`/issues/${st.current.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
    st.current = null; save(st);
    if ((st.failures ?? 0) >= 3) { fs.writeFileSync(path.join(DIR, 'PAUSED'), 'otomatis: 3 kegagalan beruntun\n'); return log('DIJEDA otomatis: 3 kegagalan beruntun'); }
    if (ok) st.failures = 0;
  }
  if (st.pendingPush) {
    // Langkah KODE: tulis meta dari AI ke samping draf, lalu push-draft (pengayaan + gerbang cek-SEO + kirim sebagai review).
    const file = st.pendingPush.path;
    const abs = path.resolve(ROOT, file);
    try { if (st.pendingPush.meta) fs.writeFileSync(abs + '.meta.json', JSON.stringify(st.pendingPush.meta, null, 2)); } catch (e) { log('tulis meta gagal: ' + e.message); }
    const twinArgs = st.pendingPush.twinOf ? ['--lang', 'en', '--twin-of', st.pendingPush.twinOf] : [];
    const r = spawnSync(process.execPath, ['scripts/marketing/push-draft.mjs', file, ...twinArgs], { cwd: ROOT, encoding: 'utf8', timeout: 420_000 }); // pemeriksaan sumber membuka halaman
    const slugOut = /^slug: (\S+)/m.exec(String(r.stdout || ''))?.[1] ?? null;
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-3).join(' | ').slice(0, 300);
    const reason = /^DITOLAK[^\n]*/m.exec(String(r.stderr || ''))?.[0].slice(0, 900) ?? out;
    st = applyPush(st, r.status === 0, { slug: slugOut, code: r.status, reason }); save(st);
    return log(r.status === 0 ? `artikel dikirim ke admin sebagai review: ${file}` : `kirim artikel GAGAL (${r.status}): ${out}`);
  }
  if ((st.providerWaitUntil ?? 0) > now.getTime()) return; // beri failover waktu mengganti model
  const issues = await j(`/companies/${COMPANY}/issues`);
  const open = countOpen(issues.issues ?? issues, st.coldreach?.issueId, now.getTime());
  const rules = await readGuidelines();
  const pendingGuidelines = rules.filter((r) => r.status === 'pending' && (!r.thread?.length ? !r.ai_summary : r.thread[r.thread.length - 1].role === 'owner')).map((r) => ({ id: r.id, raw_text: r.raw_text || r.body, thread: r.thread ?? [] }));
  const d = decideNext(st, { now, freeMemMB: os.freemem() / 1048576, openIssues: open, pendingGuidelines });
  if (d.action === 'wait') return;
  const agents = await j(`/companies/${COMPANY}/agents`);
  const ag = agents.find((a) => a.name === d.agent);
  if (!ag) return log(`agen ${d.agent} tidak ditemukan`);
  // Paperclip menjeda agen otomatis setelah run gagal; agen yang dijeda tidak bisa dipanggil, jadi bangunkan dulu (pola sama dengan Mega).
  const cur = await j(`/agents/${ag.id}`);
  if (['paused', 'error'].includes(cur.status)) { await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} }); log(`agen ${ag.name} dibangunkan (status ${cur.status})`); }
  const t = TASKS[d.task](d);
  if (d.task !== 'interpret-guidelines') t.description += renderGuidelines(rules, 'artikel'); // arahan owner yang sudah dikonfirmasi ikut ke tiap tugas
  const iss = await j(`/companies/${COMPANY}/issues`, { method: 'POST', body: { ...t, assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
  st.current = { task: d.task, issueId: iss.id, at: now.toISOString(), ...(d.task === 'interpret-guidelines' ? { ids: d.items.map((x) => x.id) } : {}) }; save(st);
  log(`tugas dibuat: ${d.task} -> ${d.agent} (${iss.id.slice(0, 8)})`);
}

const once = process.argv.includes('--once');
const run = async () => { try { await tick(); } catch (e) { log('galat: ' + e.message); } };
await run();
if (!once) setInterval(run, TICK_MS);
