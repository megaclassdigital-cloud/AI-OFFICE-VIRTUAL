#!/usr/bin/env node
// email-send.mjs — pengirim email cold lewat akun Outlook.com (Microsoft Graph, OAuth device-code). Password TIDAK pernah dipakai/disimpan.
//   node scripts/marketing/email-send.mjs login              -> HANYA owner: tampil kode + alamat; masuk di browser, setujui izin "kirim email", selesai
//   node scripts/marketing/email-send.mjs status             -> login/izin, batas hari ini, jadwal slot acak, kesehatan
//   node scripts/marketing/email-send.mjs enqueue <draf.json> -> {"to","subject","body","temuan","nama"}: divalidasi KODE lalu masuk antrean
//   node scripts/marketing/email-send.mjs send-due           -> kirim SATU email bila aturan mengizinkan (dipanggil orkestrator tiap tick)
// Syarat: OUTLOOK_CLIENT_ID di .env (aplikasi publik, tanpa secret). Pengaturan admin (outreach-settings.json): email_aktif harus true.
// Aturan adaptif dan batas ada di email-core.mjs (pemanasan, slot acak tiap hari, batas turun otomatis bila ada tanda diblokir).
import fs from 'node:fs';
import path from 'node:path';
import { hasProfile, sendViaOutlookWeb, checkRepliesViaOutlookWeb } from './outlook-web.mjs';
import { applyOutcome, canSendEmailNow, composeBody, composeBodyEn, dayOf, effectiveCap, openMarkets, planDaySlots, validateEmailDraft } from './email-core.mjs';
const mk = (q) => q?.market ?? 'id';
const compose = (q, settings) => (mk(q) === 'id' ? composeBody(q.body, settings) : composeBodyEn(q.body, settings));

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/email'); const F = (n) => path.join(DIR, n);
const TOKEN = F('token.json'); const STATE = F('state.json'); const QUEUE = F('queue.jsonl'); const LEDGER = F('ledger.jsonl');
const SUPP = path.join(ROOT, 'workspace/marketing/coldreach/suppression.json');
const AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0'; const SCOPE = 'https://graph.microsoft.com/Mail.Send offline_access';
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const wr = (f, o) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(f + '.tmp', f); };
const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');
const env = () => Object.fromEntries((fs.existsSync(path.join(ROOT, '.env')) ? fs.readFileSync(path.join(ROOT, '.env'), 'utf8') : '').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const form = (o) => new URLSearchParams(o).toString();
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(body), signal: AbortSignal.timeout(30000) }).then((r) => r.json());

async function accessToken() {
  const cid = env().OUTLOOK_CLIENT_ID; if (!cid) throw new Error('OUTLOOK_CLIENT_ID belum ada di .env');
  const t = rd(TOKEN, null); if (!t?.refresh_token) throw new Error('belum login; owner jalankan: node scripts/marketing/email-send.mjs login');
  const r = await post(`${AUTH}/token`, { client_id: cid, grant_type: 'refresh_token', refresh_token: t.refresh_token, scope: SCOPE });
  if (!r.access_token) throw new Error('token ditolak: ' + (r.error_description ?? r.error ?? '?').split('\r')[0].slice(0, 160));
  if (r.refresh_token) wr(TOKEN, { ...t, refresh_token: r.refresh_token, at: new Date().toISOString() });
  return r.access_token;
}
/** Murni: klasifikasi hasil Graph → 'ok' | 'throttle' | 'block' | 'bounce' | 'error'. */
export function classify(status, bodyText = '') {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 429 || /throttl|TooManyRequests|ApplicationThrottled/i.test(bodyText)) return 'throttle';
  if (/SendQuota|quota|blocked|suspend|spam|reputation|AccountSuspended|550 5\.7|ErrorSendAsDenied|restricted/i.test(bodyText) || status === 403) return 'block';
  if (/recipient|invalid.*address|ErrorInvalidRecipients/i.test(bodyText)) return 'bounce';
  return 'error';
}

/** Murni: klasifikasi galat SMTP (kode balasan + teks) → 'throttle' | 'block' | 'bounce' | 'auth' | 'error'. */
export function classifySmtp(code, text = '') {
  const t = String(text);
  if (code === 535 || /5\.7\.139|basic authentication is disabled|authentication unsuccessful|AUTH/i.test(t) && /535|auth/i.test(t)) return 'auth';
  if (code === 421 || code === 450 || code === 451 || code === 452 || /throttl|too many|rate limit|4\.7\./i.test(t)) return 'throttle';
  if (/5\.1\.1|5\.1\.10|user unknown|recipient.*(not found|rejected)|no such user|mailbox unavailable/i.test(t)) return 'bounce';
  if (code === 550 || code === 554 || /5\.7\.|spam|blocked|suspend|reputation|policy|quota/i.test(t)) return 'block';
  return 'error';
}
async function sendSmtp(item, settings, gmail = false) {
  const e = env(); const U = gmail ? e.GMAIL_SMTP_USER : e.OUTLOOK_SMTP_USER; const P = gmail ? e.GMAIL_SMTP_PASS : e.OUTLOOK_SMTP_PASS;
  if (!U || !P) return { outcome: 'auth', detail: (gmail ? 'GMAIL_SMTP_USER/GMAIL_SMTP_PASS' : 'OUTLOOK_SMTP_USER/OUTLOOK_SMTP_PASS') + ' belum ada di .env' };
  const nodemailer = (await import('nodemailer')).default;
  const tx = nodemailer.createTransport({ host: gmail ? 'smtp.gmail.com' : (e.SMTP_HOST || 'smtp-mail.outlook.com'), port: gmail ? 587 : (Number(e.SMTP_PORT) || 587), secure: false, requireTLS: true, auth: { user: U, pass: P }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 });
  try {
    await tx.sendMail({ from: settings?.email_nama ? `"${String(settings.email_nama).replace(/"/g, '')}" <${U}>` : U, to: item.to, subject: item.subject, text: composeBody(item.body, settings) });
    return { outcome: 'ok', detail: '' };
  } catch (err) { return { outcome: classifySmtp(err.responseCode, `${err.response ?? ''} ${err.message ?? ''}`), detail: String(err.message ?? '').slice(0, 200) }; }
}

async function main() {
  const [cmd, arg] = process.argv.slice(2); fs.mkdirSync(DIR, { recursive: true }); const now = Date.now();
  const settings = rd(path.join(ROOT, 'workspace/marketing/outreach-settings.json'), null);
  const st = rd(STATE, { startDate: null, health: {}, lastSentAtMs: null, slotsDay: null, slots: [] });
  if (cmd === 'login') {
    const cid = env().OUTLOOK_CLIENT_ID; if (!cid) return out({ galat: 'OUTLOOK_CLIENT_ID belum ada di .env (daftarkan aplikasi publik di Entra: akun pribadi, izin delegasi Mail.Send)' });
    const dc = await post(`${AUTH}/devicecode`, { client_id: cid, scope: SCOPE }); if (!dc.device_code) return out({ galat: dc.error_description ?? dc.error });
    console.error(`\nBuka ${dc.verification_uri} dan masukkan kode: ${dc.user_code}\nMasuk dengan akun Outlook yang akan mengirim, setujui izin "kirim email", lalu tunggu di sini.\n`);
    const until = Date.now() + dc.expires_in * 1000;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, (dc.interval ?? 5) * 1000));
      const t = await post(`${AUTH}/token`, { client_id: cid, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: dc.device_code });
      if (t.refresh_token) { wr(TOKEN, { refresh_token: t.refresh_token, at: new Date().toISOString() }); st.startDate = st.startDate ?? dayOf(now); wr(STATE, st); return out({ ok: true, catatan: 'login tersimpan; kampanye email dimulai ' + st.startDate }); }
      if (t.error && t.error !== 'authorization_pending' && t.error !== 'slow_down') return out({ galat: t.error_description ?? t.error });
    }
    return out({ galat: 'kode kedaluwarsa; ulangi login' });
  }
  const queue = rl(QUEUE); const ledger = rl(LEDGER); const day = dayOf(now);
  const sentToday = ledger.filter((e) => e.type === 'sent' && dayOf(Date.parse(e.at)) === day).length;
  { const cap = effectiveCap({ startDate: st.startDate, nowMs: now, settings, state: st.health }); // rencana ulang bila hari baru ATAU batas naik (mis. email baru diaktifkan/dimulai) sementara slot hari ini masih kosong/kurang
    if (st.slotsDay !== day || ((st.slots ?? []).length === 0 && cap > sentToday)) { { const ps = planDaySlots({ nowMs: now, n: Math.max(0, cap - sentToday) }); st.slots = ps.map((x) => x.t); st.slotMarkets = ps.map((x) => x.market); } st.slotsDay = day; wr(STATE, st); } }
  const decision = canSendEmailNow({ nowMs: now, startDate: st.startDate, settings, state: st.health, sentToday, lastSentAtMs: st.lastSentAtMs, slots: st.slots });
  if (cmd === 'status') return out({ masuk: fs.existsSync(TOKEN), mulai: st.startDate, antrean: queue.filter((q) => q.status === 'siap').length, terkirimHariIni: sentToday, batasHariIni: effectiveCap({ startDate: st.startDate, nowMs: now, settings, state: st.health }), slotHariIni: st.slots.map((t) => new Date(t + 420 * 60000).toISOString().slice(11, 16) + ' WIB'), kesehatan: st.health, keputusan: decision });
  if (cmd === 'mark') { // owner/kode menandai: mark <alamat> replied|whatsapp  (hubungi lewat WhatsApp = tidak perlu follow up)
    const kind = process.argv[4]; if (!/^[^\s@]+@[^\s@]+$/.test(arg ?? '') || !['replied', 'whatsapp'].includes(kind)) return out({ galat: 'pakai: mark <alamat> replied|whatsapp' });
    const c = rd(F('contacts.json'), {}); c[arg.toLowerCase()] = { ...(c[arg.toLowerCase()] ?? {}), [kind]: true, at: new Date().toISOString() }; wr(F('contacts.json'), c); return out({ ok: true });
  }
  if (cmd === 'reconcile') { // baca Item Terkirim + Kotak Masuk + Sampah: tandai terbukti terkirim (verifiedAt) dan balasan; dasar follow up dan laporan admin
    const sent = queue.filter((q) => q.status === 'terkirim'); if (!sent.length) return out({ ok: true, catatan: 'belum ada email terkirim untuk dicek' });
    const r = await checkRepliesViaOutlookWeb(sent); if (!r.ok) { st.mailboxError = r.detail; wr(STATE, st); return out({ ok: false, detail: r.detail }); }
    const stamp = new Date(now).toISOString(); let verified = 0; let replies = 0; const c = rd(F('contacts.json'), {});
    const next = queue.map((q) => {
      if (q.status !== 'terkirim') return q; const o = { ...q };
      if (r.terkirim?.[q.to]?.balas && !o.verifiedAt) { o.verifiedAt = stamp; verified++; }
      if ((r.hasil?.[q.to]?.balas || c[q.to]?.replied) && !o.replied) { o.replied = true; o.repliedAt = stamp; o.replyNote = c[q.to]?.replied ? 'ditandai manual' : (r.hasil[q.to].baris?.[0] ?? '').slice(0, 160); replies++; }
      if (c[q.to]?.whatsapp && !o.replied) { o.replied = true; o.repliedAt = stamp; o.replyNote = 'menghubungi lewat WhatsApp'; replies++; }
      return o;
    });
    fs.writeFileSync(QUEUE, next.map((q) => JSON.stringify(q)).join('\n') + '\n'); st.mailboxCheckedAtMs = now; st.mailboxError = null; wr(STATE, st);
    return out({ ok: true, dicek: sent.length, terbukti: verified, balasanBaru: replies });
  }
  if (cmd === 'enqueue') {
    const d = rd(path.resolve(arg ?? ''), null); if (!d) return out({ galat: 'berkas draf tidak terbaca' });
    const supp = rd(SUPP, []).map(String); const existing = queue.map((q) => q.to);
    const v = validateEmailDraft(d, { suppression: supp, existing }); if (!v.ok) return out({ ok: false, alasan: v.alasan });
    fs.appendFileSync(QUEUE, JSON.stringify({ to: d.to.trim().toLowerCase(), subject: d.subject.trim(), body: d.body.trim(), temuan: d.temuan, nama: d.nama ?? null, status: 'siap', addedAt: new Date().toISOString() }) + '\n'); return out({ ok: true });
  }
  if (cmd === 'mulai') { // transport web: setelah owner login Outlook web, mulai hitungan pemanasan hari ini
    if (!hasProfile()) return out({ galat: 'login Outlook web dulu: node scripts/marketing/outlook-web.mjs login' });
    st.startDate = st.startDate ?? dayOf(now); wr(STATE, st); return out({ ok: true, catatan: 'kampanye email dimulai ' + st.startDate });
  }
  if (cmd === 'web-test') { // kirim SATU email uji ke alamat yang owner berikan (alamat sendiri); di luar antrean dan batas
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(arg ?? '')) return out({ galat: 'pakai: web-test <alamat-email-anda>' });
    const r = await sendViaOutlookWeb({ to: arg, subject: `Uji pengirim Mega Class ${new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16).replace(':', '')}`, body: 'Ini email uji dari sistem Mega Class Digital. Abaikan saja.' }); return out(r);
  }
  if (cmd === 'smtp-test') { // HANYA verifikasi login SMTP (tanpa mengirim); sukses = kampanye email dimulai hari ini
    const e = env(); if (!e.OUTLOOK_SMTP_USER || !e.OUTLOOK_SMTP_PASS) return out({ galat: 'isi OUTLOOK_SMTP_USER dan OUTLOOK_SMTP_PASS (app password) di .env dulu' });
    const nodemailer = (await import('nodemailer')).default;
    try { await nodemailer.createTransport({ host: e.SMTP_HOST || 'smtp-mail.outlook.com', port: Number(e.SMTP_PORT) || 587, secure: false, requireTLS: true, auth: { user: e.OUTLOOK_SMTP_USER, pass: e.OUTLOOK_SMTP_PASS }, connectionTimeout: 20000 }).verify(); }
    catch (err) { return out({ ok: false, hasil: classifySmtp(err.responseCode, `${err.response ?? ''} ${err.message ?? ''}`), detail: String(err.message).slice(0, 200) }); }
    st.startDate = st.startDate ?? dayOf(now); wr(STATE, st); return out({ ok: true, catatan: 'login SMTP berhasil; kampanye email dimulai ' + st.startDate });
  }
  if (cmd !== 'send-due') return out({ galat: 'pakai: login | smtp-test | status | enqueue <draf.json> | send-due' });
  if (!decision.allow) return out({ terkirim: false, kode: decision.code, alasan: decision.reason });
  // Pilih item untuk pasar yang jendelanya sedang terbuka; utamakan pasar slot yang sedang dilayani (slot ke-sentToday).
  const openNow = openMarkets(now); const slotMarket = (st.slotMarkets ?? [])[sentToday];
  // Draf diperiksa ulang saat kirim: draf yang dibuat sebelum aturan gaya berubah tidak boleh ikut terkirim.
  const sendable = (q) => q.status === 'siap' && openNow.includes(mk(q)) && validateEmailDraft(q, { tahap: q.tahap ?? 1 }).ok;
  const item = queue.find((q) => mk(q) === slotMarket && sendable(q)) ?? queue.find(sendable);
  if (!item) return out({ terkirim: false, kode: 'antrean-kosong', pasarTerbuka: openNow, catatan: 'tidak ada email siap untuk pasar yang jendelanya terbuka sekarang' });
  // "Buka toko": sekali sehari, SEBELUM email prospek pertama, kirim satu email uji ke owner. Gagal = tidak ada email prospek hari itu (akun belum sehat).
  if (st.warmupDay !== day) {
    if (st.warmupFailAtMs && now - st.warmupFailAtMs < 30 * 60000) return out({ terkirim: false, kode: 'cek-harian-menunggu', catatan: 'cek harian gagal tadi; coba lagi setelah 30 menit' });
    const to = env().WARMUP_TO || 'farrelkha@gmail.com'; const tgl = new Date(now + 420 * 60000).toISOString().slice(0, 10);
    const w = { to, subject: `Cek pengirim harian ${tgl}`, body: `Ini email cek harian dari agen email Mega Class Digital (${tgl}). Pengirim aktif dan siap bekerja hari ini. Abaikan saja; kalau masuk Spam, tandai "Bukan spam" supaya reputasi pengirim terjaga.` };
    let r = hasProfile() ? await sendViaOutlookWeb(w) : { outcome: 'auth', detail: 'profil Outlook belum ada' }; let via = 'outlook';
    if (r.outcome !== 'ok') { const g = await sendSmtp(w, settings, true); if (g.outcome === 'ok') { r = g; via = 'gmail'; } }
    if (r.outcome === 'block') { st.health = applyOutcome(st.health, 'block', now); wr(STATE, st); }
    if (r.outcome !== 'ok') { st.warmupFailAtMs = now; wr(STATE, st); }
    if (r.outcome !== 'ok') return out({ terkirim: false, kode: 'cek-harian-gagal', hasil: r.outcome, detail: r.detail, catatan: 'email prospek hari ini ditunda sampai cek harian berhasil' });
    st.warmupDay = day; st.lastSentAtMs = now; wr(STATE, st); fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date(now).toISOString(), type: 'warmup', to, via }) + '\n');
    return out({ terkirim: false, kode: 'cek-harian-ok', via, catatan: 'cek harian terkirim; email prospek menyusul di jadwal berikutnya' });
  }
  let outcome = 'error'; let detail = ''; let via = 'outlook';
  // Catat setiap percobaan di item antrean (dibaca laporan admin: terkirim / belum / error beserta alasannya).
  const saveItem = () => fs.writeFileSync(QUEUE, queue.map((q) => JSON.stringify(q.to === item.to ? item : q)).join('\n') + '\n');
  const noteTry = (hasil, d) => { if (hasil !== 'ok') fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date(now).toISOString(), type: 'fail', to: item.to, market: mk(item), hasil, detail: String(d ?? '').slice(0, 160) }) + String.fromCharCode(10)); item.lastTry = { at: new Date(now).toISOString(), hasil, detail: String(d ?? '').slice(0, 200) }; item.tries = (item.tries ?? 0) + 1; saveItem(); };
  const fail = (o) => { noteTry(o.hasil, o.detail); return out(o); };
  const transport = env().EMAIL_TRANSPORT || (fs.existsSync(TOKEN) ? 'graph' : hasProfile() ? 'web' : 'smtp'); // web = Outlook web (SMTP basic auth ditutup Microsoft)
  if (transport === 'web') {
    const r = await sendViaOutlookWeb({ to: item.to, subject: item.subject, body: compose(item, settings) }); outcome = r.outcome; detail = r.detail;
    if (outcome !== 'ok' && outcome !== 'bounce') { // Outlook tidak bisa kirim (login habis, galat tampilan, atau pembatasan): cadangan Gmail bila disetel di .env
      const g = await sendSmtp(item, settings, true);
      if (g.outcome === 'ok') { outcome = 'ok'; detail = ''; via = 'gmail'; }
      else if (outcome === 'auth') return fail({ terkirim: false, hasil: 'auth', detail: r.detail + ' | gmail: ' + g.detail, kesehatan: st.health });
      else if (outcome === 'error') return fail({ terkirim: false, hasil: 'error', detail: detail + ' | gmail: ' + g.detail, kesehatan: st.health }); // tidak pasti: tidak menandai terkirim dan tidak menghukum batas
    }
  } else if (transport === 'smtp') { // jalur SMTP (app password)
    const r = await sendSmtp(item, settings); outcome = r.outcome; detail = r.detail;
    if (outcome === 'auth') return fail({ terkirim: false, hasil: 'auth', detail: 'SMTP menolak login (app password salah atau jalur ditutup Microsoft); tidak dihitung sebagai blokir', kesehatan: st.health });
  } else try {
    const tok = await accessToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ message: { subject: item.subject, body: { contentType: 'Text', content: compose(item, settings) }, toRecipients: [{ emailAddress: { address: item.to } }] }, saveToSentItems: true }) });
    detail = res.ok ? '' : (await res.text()).slice(0, 300); outcome = classify(res.status, detail);
  } catch (e) { detail = String(e.message).slice(0, 200); }
  st.health = applyOutcome(st.health, outcome, now);
  if (outcome === 'ok' || outcome === 'bounce') item.status = outcome === 'ok' ? 'terkirim' : 'gagal-alamat';
  if (outcome === 'ok') { item.sentAt = new Date(now).toISOString(); item.via = via; }
  noteTry(outcome, detail); // simpan status + percobaan terakhir untuk semua hasil
  if (outcome === 'ok') { st.lastSentAtMs = now; fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date(now).toISOString(), type: 'sent', to: item.to, market: mk(item), via }) + '\n'); }
  wr(STATE, st); return out({ terkirim: outcome === 'ok', hasil: outcome, detail: outcome === 'ok' ? undefined : detail, kesehatan: st.health });
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { out({ galat: String(e.message).split('\n')[0] }); process.exit(1); });
