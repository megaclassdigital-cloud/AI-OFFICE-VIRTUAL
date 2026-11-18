// email-lane.mjs — jalur draf cold email (18 Nov 2026). KODE memilih kandidat dari database internal (alamat email yang tercatat dari situs/Maps bisnis itu sendiri);
// AGEN membuka situsnya, menemukan temuan spesifik, menulis draf; KODE memvalidasi (validateEmailDraft + alamat harus kandidat) lalu memasukkan ke antrean email.
// Tidak mengirim apa pun: pengiriman = email-send.mjs send-due (gerbang pemanasan, jadwal acak, batas admin).
import fs from 'node:fs';
import path from 'node:path';
import { validateEmailDraft } from './email-core.mjs';
import { readDb } from './db-feed.mjs';

export const ELANE = Object.freeze({ minReady: 6, need: 4, maxRunsPerDay: 3, timeoutMin: 30, minFreeMB: 650 });
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const BAD_LOCAL = /^(no-?reply|noreply|donotreply|mailer-daemon|postmaster|abuse|privacy|webmaster)$/i;
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && !BAD_LOCAL.test(e.split('@')[0]) && !/(example|sentry|wixpress|domain)\./i.test(e) && !/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(e);

/** Murni: kandidat email. Prioritas: punya website (agen bisa menemukan temuan), lalu terbaru. */
export function pickEmailCandidates(db, queue = [], suppression = [], n = 4) {
  const used = new Set(queue.map((q) => String(q.to).toLowerCase())); const supp = new Set(suppression.map((s) => String(s).toLowerCase())); const seen = new Set(); const out = [];
  const rows = [...db].sort((a, b) => (b.website ? 1 : 0) - (a.website ? 1 : 0) || String(b.diambil ?? '').localeCompare(String(a.diambil ?? '')));
  for (const c of rows) {
    const email = (c.kontak?.email ?? []).map((e) => String(e).trim().toLowerCase()).find((e) => okEmail(e) && !used.has(e) && !supp.has(e) && !seen.has(e));
    if (!email) continue; seen.add(email);
    out.push({ nama: c.nama, kategori: c.kategori ?? '', kota: c.kota ?? '', email, website: c.website ?? null, personil: (c.personil ?? []).map((p) => p.nama).slice(0, 2) });
    if (out.length >= n) break;
  }
  return out;
}

export function emailTask({ draftPath, candidates }) {
  return {
    title: `Tulis ${candidates.length} draf email cold outreach`,
    description: [
      'KANDIDAT DARI DATABASE INTERNAL (kode sudah memilih; alamat email berasal dari situs/profil publik bisnis itu sendiri). Hanya mereka; jangan menambah alamat lain:',
      ...candidates.map((c, i) => `${i + 1}. ${c.nama} | ${c.kategori} | ${c.kota} | email ${c.email} | situs: ${c.website ?? 'tidak ada'}${c.personil.length ? ' | personil: ' + c.personil.join(', ') : ''}`),
      'Untuk tiap kandidat: BUKA situsnya (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs open <url>), temukan SATU masalah spesifik yang benar-benar kamu lihat (mis. "situs tidak nyaman dibuka di ponsel", "tidak ada tombol booking online", "belum ada halaman layanan"), lalu tulis email pertamanya. Tanpa situs: lewati kandidatnya.',
      'ATURAN EMAIL: subjek 8-70 karakter, spesifik dan jujur (jangan "Re:"/"Fwd:", jangan huruf kapital semua); isi 200-900 karakter, bahasa Indonesia sopan, sebut temuan spesifik itu, tawarkan saran singkat gratis, TANPA tautan, TANPA kata promo/diskon/gratis!/dijamin; JANGAN tulis tanda tangan atau baris STOP (kode menambahkannya). Setiap email harus berbeda isi dan susunannya, bukan templat yang diganti nama.',
      `Tulis berkas ${draftPath} (UTF-8): {"drafts":[{"to":"<email kandidat>","subject","body","temuan":"<temuan spesifik, min 20 karakter>","nama":"<nama bisnis>"}]}.`,
      'Isi body WAJIB mengandung kata "STOP" satu kali dalam kalimat jalan keluar singkat (mis. "Kalau tidak berkenan, balas STOP."). BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.',
    ].join('\n'),
  };
}

/** Murni + I/O berkas: validasi draf agen lalu masukkan ke antrean. Mengembalikan { accepted:[], rejected:[] }. */
export function intake({ draftFile, emailDir, suppressionFile, allowed = [], now = Date.now() }) {
  const queueFile = path.join(emailDir, 'queue.jsonl'); fs.mkdirSync(emailDir, { recursive: true });
  const queue = rl(queueFile); const supp = rd(suppressionFile, []).map(String); const existing = queue.map((q) => q.to);
  const ok = new Set(allowed.map((e) => e.toLowerCase())); const accepted = []; const rejected = [];
  for (const d of (rd(draftFile, null)?.drafts ?? [])) {
    const to = String(d?.to ?? '').trim().toLowerCase();
    if (ok.size && !ok.has(to)) { rejected.push({ to, subject: d?.subject, alasan: 'bukan kandidat dari database' }); continue; }
    const v = validateEmailDraft(d, { suppression: supp, existing: [...existing, ...accepted.map((a) => a.to)] });
    if (!v.ok) { rejected.push({ to, subject: d?.subject, alasan: v.alasan }); continue; }
    const item = { to, subject: String(d.subject).trim(), body: String(d.body).trim(), temuan: d.temuan, nama: d.nama ?? null, status: 'siap', addedAt: new Date(now).toISOString() };
    fs.appendFileSync(queueFile, JSON.stringify(item) + '\n'); accepted.push(item);
  }
  for (const r of rejected) fs.appendFileSync(path.join(emailDir, 'rejects.jsonl'), JSON.stringify({ at: new Date(now).toISOString(), to: r.to, subject: r.subject ?? null, alasan: r.alasan }) + '\n'); // dibaca laporan admin: draf yang ditolak kode
  return { accepted, rejected };
}

export function readyCount(queue) { return queue.filter((q) => q.status === 'siap').length; }

/** Murni: apakah boleh membuat tugas draf baru sekarang? */
export function shouldStart({ st, ready, candidates, freeMemMB, hourWib, runsToday, enabled }) {
  if (!enabled) return { go: false, why: 'email dimatikan di pengaturan admin' };
  if (st?.issueId) return { go: false, why: 'tugas draf masih berjalan' };
  if (hourWib < 5) return { go: false, why: 'jam sepi (00-05 WIB)' };
  if (!(freeMemMB >= ELANE.minFreeMB)) return { go: false, why: `RAM ${Math.round(freeMemMB)} MB < ${ELANE.minFreeMB}` };
  if (runsToday >= ELANE.maxRunsPerDay) return { go: false, why: `batas ${ELANE.maxRunsPerDay} tugas draf/hari` };
  if (ready >= ELANE.minReady) return { go: false, why: `antrean siap ${ready} >= ${ELANE.minReady}` };
  if (!candidates.length) return { go: false, why: 'tidak ada kandidat beralamat email di database' };
  return { go: true, why: 'antrean email kurang' };
}

/** Satu langkah lane. deps seperti coldreach-lane.tickLane; root = akar repo. Mengembalikan state baru. */
export async function tickEmailLane({ j, company, root, log, freeMemMB, now = new Date(), state = {}, settings = null }) {
  const emailDir = path.join(root, 'workspace/marketing/email'); fs.mkdirSync(emailDir, { recursive: true });
  const suppFile = path.join(root, 'workspace/marketing/coldreach/suppression.json');
  const st = { ...state }; const day = now.toISOString().slice(0, 10); if (st.day !== day) { st.day = day; st.runsToday = 0; }
  if (st.issueId) {
    const iss = await j(`/issues/${st.issueId}`).catch(() => null);
    if (iss && iss.status === 'done') {
      const r = intake({ draftFile: st.draft, emailDir, suppressionFile: suppFile, allowed: st.cands ?? [], now: now.getTime() });
      log(`draf email selesai: ${r.accepted.length} masuk antrean, ${r.rejected.length} ditolak${r.rejected.length ? ' (' + r.rejected.slice(0, 3).map((x) => `${x.to}: ${x.alasan}`).join('; ') + ')' : ''}`);
      return { ...st, issueId: null, draft: null, cands: null };
    }
    const age = (now - new Date(st.at)) / 60000;
    if (!iss || ['cancelled', 'blocked'].includes(iss.status) || age > ELANE.timeoutMin) {
      if (iss && !['done', 'cancelled'].includes(iss.status)) await j(`/issues/${st.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
      log(`draf email ${iss?.status ?? 'hilang'} / ${Math.round(age)} menit: dilepas`); return { ...st, issueId: null, draft: null, cands: null };
    }
    return st;
  }
  const queue = rl(path.join(emailDir, 'queue.jsonl'));
  const candidates = pickEmailCandidates(readDb(root), queue, rd(suppFile, []), ELANE.need);
  const d = shouldStart({ st, ready: readyCount(queue), candidates, freeMemMB, hourWib: new Date(now.getTime() + 420 * 60000).getUTCHours(), runsToday: st.runsToday ?? 0, enabled: settings?.email_aktif === true });
  if (!d.go) return st;
  const agents = await j(`/companies/${company}/agents`); const ag = agents.find((a) => a.name === 'Prospek Maps dan WhatsApp'); if (!ag) { log('agen Prospek Maps dan WhatsApp tidak ada'); return st; }
  const n = st.runsToday ?? 0; const draft = path.join(emailDir, `draft-${day}-${n + 1}.json`);
  const t = emailTask({ draftPath: draft, candidates });
  const cur = await j(`/agents/${ag.id}`); if (['paused', 'error'].includes(cur.status)) await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} });
  const iss = await j(`/companies/${company}/issues`, { method: 'POST', body: { ...t, assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
  log(`draf email dibuat: ${candidates.length} kandidat (antrean siap ${readyCount(queue)})`);
  return { ...st, issueId: iss.id, at: now.toISOString(), draft, runsToday: n + 1, cands: candidates.map((c) => c.email) };
}
