// email-lane.mjs — jalur draf cold email (18 Nov 2026). KODE memilih kandidat dari database internal (alamat email yang tercatat dari situs/Maps bisnis itu sendiri);
// AGEN membuka situsnya, menemukan temuan spesifik, menulis draf; KODE memvalidasi (validateEmailDraft + alamat harus kandidat) lalu memasukkan ke antrean email.
// Tidak mengirim apa pun: pengiriman = email-send.mjs send-due (gerbang pemanasan, jadwal acak, batas admin).
import fs from 'node:fs';
import path from 'node:path';
import { validateEmailDraft, cleanEmailText, dueFollowUps, BLOCKED_TLDS, domainOf, FREE_MAIL } from './email-core.mjs';
import { ANTI_SLOP_RULES } from './humanize.mjs';
import { readDb } from './db-feed.mjs';

export const ELANE = Object.freeze({ minReady: 10, minReadyAbroad: 6, need: 5, maxRunsPerDay: 6, timeoutMin: 30, minFreeMB: 650 });
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const BAD_LOCAL = /^(no-?reply|noreply|donotreply|mailer-daemon|postmaster|abuse|privacy|webmaster|.*(pengaduan|complaint|legal|hrd|career|karir|recruit|press|billing|invoice|unsubscribe).*)$/i;
/** Portal, marketplace, dan platform pihak ketiga: alamatnya milik platform, bukan bisnis sasaran (audit 20 Nov 2026: draf nyasar ke kotak pengaduan Rumah123 dan portal ERA). */
export const PORTAL_DOMAINS = /(^|\.)(rumah123|eraindonesia|era|99|olx|tokopedia|shopee|lazada|bukalapak|blibli|grab|gojek|traveloka|tiket|booking|agoda|tripadvisor|chope|zomato|yelp|google|facebook|instagram|linktr|wixsite|blogspot|wordpress|squarespace|weebly|yellowpages|whitepages|healthgrades|zocdoc|angi|thumbtack|houzz)\.[a-z.]+$/i;
export const regDomain = (h) => { const p = String(h ?? '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0].split('.'); const two = /^(co|com|or|web|go|ac|sch|net|org|biz)$/.test(p.at(-2) ?? '') && (p.at(-1)?.length ?? 0) === 2; return p.slice(two ? -3 : -2).join('.'); };
/** Murni: alasan alamat ini BUKAN sasaran yang layak (atau null). Bila bisnis punya situs, domain email harus sama dengan domain situsnya (surel gratis dikecualikan). */
export function badTarget(email, website, market = 'id') {
  const d = domainOf(email); if (PORTAL_DOMAINS.test(d)) return 'alamat milik portal/platform pihak ketiga';
  if (market !== 'id' && /\.(org|gov|edu|mil)$/i.test(d)) return 'lembaga nirlaba/pemerintah/kampus bukan sasaran';
  if (website && !FREE_MAIL.test(d) && regDomain(d) !== regDomain(website)) return `domain email (${d}) beda dari situs bisnisnya (${regDomain(website)}): mungkin entitas lain`;
  return null;
}
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && !BAD_LOCAL.test(e.split('@')[0]) && !/(example|sentry|wixpress|domain)\./i.test(e) && !/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(e);

/** Murni: kandidat email. Prioritas: punya website (agen bisa menemukan temuan), lalu terbaru. */
export function pickEmailCandidates(db, queue = [], suppression = [], n = 4, market = 'id') {
  const used = new Set(queue.map((q) => String(q.to).toLowerCase())); const supp = new Set(suppression.map((s) => String(s).toLowerCase())); const seen = new Set(); const out = [];
  // Satu alamat per domain bisnis: domain yang sudah ada di antrean atau di kandidat ini dilewati (surel gratis dikecualikan). Luar negeri: lembaga nirlaba/pemerintah/kampus (.org/.gov/.edu) bukan sasaran.
  const doms = new Set(queue.map((q) => domainOf(q.to)).filter((d) => d && !FREE_MAIL.test(d)));
  const okDom = (e, site) => { const d = domainOf(e); return !(doms.has(d) && !FREE_MAIL.test(d)) && !badTarget(e, site, market); };
  const rows = [...db].sort((a, b) => (b.website ? 1 : 0) - (a.website ? 1 : 0) || String(b.diambil ?? '').localeCompare(String(a.diambil ?? '')));
  for (const c of rows) {
    if ((c.pasar ?? 'id') !== market) continue;
    const email = (c.kontak?.email ?? []).map((e) => String(e).trim().toLowerCase()).find((e) => okEmail(e) && !used.has(e) && !supp.has(e) && !seen.has(e) && !BLOCKED_TLDS.test(e.split('@')[1] ?? '') && okDom(e, c.website));
    if (!email) continue; seen.add(email); doms.add(domainOf(email));
    out.push({ nama: c.nama, kategori: c.kategori ?? '', kota: c.kota ?? '', email, website: c.website ?? null, personil: (c.personil ?? []).map((p) => p.nama).slice(0, 2) });
    if (out.length >= n) break;
  }
  return out;
}

/**
 * Aturan email dingin dari sudut PENERIMA (pemilik usaha lokal yang tidak kenal pengirim). Draf lama gagal karena: terlalu panjang, memuji dulu, klaim umum
 * ("banyak calon pasien...", "tingkatkan conversion"), menawarkan bantuan, dan tanpa pertanyaan nyata yang bisa dijawab satu kalimat.
 */
export const EMAIL_RULES = [
  'ATURAN EMAIL (bayangkan kamu pemilik usaha yang menerima email ini dari orang asing; apakah kamu membalas?):',
  '- SUBJEK 6-45 karakter, huruf kecil biasa seperti email antar kolega, menyebut hal spesifik milik mereka (mis. "booking online di Dream Dermis", "jam buka di Google Maps"). Tanpa nama Mega Class Digital, tanpa tanda tanya, tanpa "Re:"/"Fwd:".',
  '- ISI 250-800 karakter (sekitar 40-110 kata), 3 sampai 5 kalimat, tanpa sapaan massal ("Halo tim X"). Susunan: (1) pengamatan spesifik yang benar-benar kamu lihat di situs mereka, dinyatakan datar sebagai fakta; (2) satu kalimat akibatnya bagi MEREKA, konkret (mis. "pasien yang mau booking malam hari tidak punya jalan selain menunggu balasan WhatsApp"), bukan klaim umum; (3) satu kalimat siapa kamu: "Saya Farrel dari Mega Class Digital, kami membuat [website custom / sistem booking / SEO] untuk usaha lokal"; (4) SATU pertanyaan pendek yang bisa dijawab satu kalimat, tentang situasi mereka (mis. "Siapa yang sekarang mengurus website Dream Dermis?" atau "Kalau saya buatkan satu halaman contoh booking untuk Dream Dermis, mau Anda lihat?").',
  '- Tepat SATU tanda tanya di seluruh isi. TANPA pujian pembuka ("situs Anda bagus/keren"), TANPA "mau saya bantu", "boleh saya kirim", "perkenalkan nama saya", "semoga email ini", TANPA jargon (conversion, online presence, optimalkan, solusi digital), TANPA klaim hasil atau angka yang tidak ada di situs mereka. DILARANG mengarang yang tidak bisa kamu lihat: "banyak pembeli jadi batal", persen, "terintegrasi dengan sistem Anda yang sudah ada", "tadi pagi saya buka" (kamu tidak tahu kapan). Tulis hanya yang tampak di halaman mereka dan akibat logisnya.',
  '- TANPA tautan di isi, TANPA tanda tangan (kode menambahkan nama, website, dan WhatsApp), TANPA "balas STOP", TANPA kata promo/diskon/gratis/dijamin. Tiap email berbeda susunan dan pembukanya, bukan templat yang diganti nama.',
].join('\n');

export const EMAIL_RULES_EN = [
  'EMAIL RULES (imagine you own a small business and a stranger writes you: would you reply?):',
  '- SUBJECT 6-60 characters, lowercase like a note between colleagues, naming something specific about THEM (e.g. "booking page at your studio"). No company name, no question mark, no "Re:"/"Fwd:".',
  '- BODY 250-900 characters (about 45-130 words), 3 to 5 sentences. (1) One specific thing you actually saw on their website, stated flatly as fact; (2) one concrete consequence for THEM; (3) one sentence saying you are Farrel from Mega Class Digital and what you build (websites, booking systems, SEO) with one concrete detail; (4) EXACTLY ONE question mark: one easy question they can answer in a sentence.',
  '- NO flattery or stock openers ("I hope this finds you well", "I came across", "I wanted to reach out", "My name is"), NO jargon (leverage, synergy, cutting-edge, seamless, unlock), NO exclamation marks, em dashes, emoji or curly quotes, NO invented claims you cannot see on their site ("many patients", percentages, "increase efficiency/revenue", "this morning", promises to integrate with their systems), NO links, NO signature (the code adds name, website and an opt-out line), NO free/guaranteed/discount words. Every email must differ in structure and opening.',
].join(String.fromCharCode(10));

export function emailTask({ draftPath, candidates, market = 'id' }) {
  if (market !== 'id') return {
    title: 'Write ' + candidates.length + ' cold outreach email drafts (' + market.toUpperCase() + ')',
    description: [
      'CANDIDATES FROM THE INTERNAL DATABASE (the code chose them; addresses come from each business own public site/profile). Only these; do not add other addresses:',
      ...candidates.map((c, i) => (i + 1) + '. ' + c.nama + ' | ' + c.kategori + ' | ' + c.kota + ' | email ' + c.email + ' | site: ' + (c.website ?? 'none')),
      'For each candidate OPEN the site (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs open <url>), find ONE specific problem you actually see (no online booking, not usable on a phone, no clear service page, slow, outdated), then write the first email in ENGLISH. No site: skip that candidate.',
      EMAIL_RULES_EN,
      'Write file ' + draftPath + ' (UTF-8): {"drafts":[{"to":"<candidate email>","subject","body","temuan":"<specific finding, min 20 chars, in English>","nama":"<business name>"}]}.',
      'Re-read the file, then call done once. The CODE validates and drops invalid drafts; you send nothing.',
    ].join(String.fromCharCode(10)),
  };
  return {
    title: `Tulis ${candidates.length} draf email cold outreach`,
    description: [
      'KANDIDAT DARI DATABASE INTERNAL (kode sudah memilih; alamat email berasal dari situs/profil publik bisnis itu sendiri). Hanya mereka; jangan menambah alamat lain:',
      ...candidates.map((c, i) => `${i + 1}. ${c.nama} | ${c.kategori} | ${c.kota} | email ${c.email} | situs: ${c.website ?? 'tidak ada'}${c.personil.length ? ' | personil: ' + c.personil.join(', ') : ''}`),
      'Untuk tiap kandidat: BUKA situsnya (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs open <url>), temukan SATU masalah spesifik yang benar-benar kamu lihat (mis. "situs tidak nyaman dibuka di ponsel", "tidak ada tombol booking online", "belum ada halaman layanan"), lalu tulis email pertamanya. Tanpa situs: lewati kandidatnya.',
      EMAIL_RULES,
      ANTI_SLOP_RULES,
      `Tulis berkas ${draftPath} (UTF-8): {"drafts":[{"to":"<email kandidat>","subject","body","temuan":"<temuan spesifik, min 20 karakter>","nama":"<nama bisnis>"}]}.`,
      'BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.',
    ].join('\n'),
  };
}

/** Tugas follow up (tahap 2): agen menulis pengingat singkat berdasarkan email pertama; kode sudah memastikan belum ada balasan/WhatsApp. */
export function followUpTask({ draftPath, items }) {
  return {
    title: `Tulis ${items.length} follow up email`,
    description: [
      'Email pertama berikut sudah terkirim dan terbukti ada di kotak surat, tetapi belum ada balasan dan penerima belum menghubungi lewat WhatsApp. Tulis SATU follow up singkat untuk tiap alamat. Hanya alamat ini.',
      ...items.map((q, i) => `${i + 1}. ${q.to} | ${q.nama ?? ''} | subjek awal: ${q.subject} | temuan awal: ${q.temuan ?? ''} | isi awal: ${String(q.body).replace(/\s+/g, ' ').slice(0, 400)}`),
      'ATURAN FOLLOW UP: subjek 6-45 karakter dan BEDA dari subjek awal; isi 80-500 karakter, 2 sampai 4 kalimat. Bawa SUDUT BARU yang belum ada di email pertama (mis. satu pengamatan lain di situs mereka, atau satu contoh konkret apa yang akan berubah bagi pelanggan mereka), sebut "Mega Class Digital" dan satu tawaran konkret (website custom, booking online, sistem, SEO), lalu tutup dengan SATU pertanyaan pendek. DILARANG kalimat "sekadar mengingatkan", "menindaklanjuti email kemarin", "apakah sudah membaca". Jangan menyalahkan karena belum membalas. Aturan lain sama dengan email pertama: tanpa pujian, tanpa "mau saya bantu", tanpa jargon, tanpa tautan, tanpa tanda tangan, tanpa "balas STOP", tepat satu tanda tanya.',
      ANTI_SLOP_RULES,
      `Tulis berkas ${draftPath} (UTF-8): {"drafts":[{"to":"<alamat>","subject","body","nama":"<nama bisnis>"}]}. BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.`,
    ].join('\n'),
  };
}

/** Murni + I/O berkas: validasi draf agen lalu masukkan ke antrean. Mengembalikan { accepted:[], rejected:[] }. */
export function intake({ draftFile, emailDir, suppressionFile, allowed = [], now = Date.now(), tahap = 1, market = 'id' }) {
  const queueFile = path.join(emailDir, 'queue.jsonl'); fs.mkdirSync(emailDir, { recursive: true });
  const queue = rl(queueFile); const supp = rd(suppressionFile, []).map(String);
  const existing = tahap === 2 ? queue.filter((q) => (q.tahap ?? 1) === 2).map((q) => q.to) : queue.map((q) => q.to); // follow up: alamat memang sudah pernah dihubungi; yang dicegah hanya tahap 2 ganda
  const parent = new Map(queue.filter((q) => (q.tahap ?? 1) === 1).map((q) => [q.to, q]));
  const ok = new Set(allowed.map((e) => e.toLowerCase())); const accepted = []; const rejected = [];
  for (const raw of (rd(draftFile, null)?.drafts ?? [])) {
    const d = { ...raw, market, subject: cleanEmailText(raw?.subject), body: cleanEmailText(raw?.body) };
    const to = String(d?.to ?? '').trim().toLowerCase();
    if (ok.size && !ok.has(to)) { rejected.push({ to, subject: d?.subject, alasan: 'bukan kandidat dari database' }); continue; }
    if (tahap === 2 && [...existing, ...accepted.map((a) => a.to)].includes(to)) { rejected.push({ to, subject: d?.subject, alasan: 'follow up sudah pernah dibuat' }); continue; }
    if (tahap === 2 && String(d.subject).trim().toLowerCase() === String(parent.get(to)?.subject ?? '').trim().toLowerCase()) { rejected.push({ to, subject: d?.subject, alasan: 'subjek follow up harus beda dari email pertama' }); continue; }
    const v = validateEmailDraft(d, { suppression: supp, existing: [...existing, ...accepted.map((a) => a.to)], tahap });
    if (!v.ok) { rejected.push({ to, subject: d?.subject, alasan: v.alasan }); continue; }
    const item = { to, subject: String(d.subject).trim(), body: String(d.body).trim(), temuan: d.temuan ?? parent.get(to)?.temuan ?? null, nama: d.nama ?? parent.get(to)?.nama ?? null, tahap, market, status: 'siap', addedAt: new Date(now).toISOString() };
    fs.appendFileSync(queueFile, JSON.stringify(item) + '\n'); accepted.push(item);
  }
  for (const r of rejected) fs.appendFileSync(path.join(emailDir, 'rejects.jsonl'), JSON.stringify({ at: new Date(now).toISOString(), to: r.to, subject: r.subject ?? null, alasan: r.alasan }) + '\n'); // dibaca laporan admin: draf yang ditolak kode
  return { accepted, rejected };
}

export function readyCount(queue, market = null) { return queue.filter((q) => q.status === 'siap' && (market === null || (q.market ?? 'id') === market)).length; }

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
  const st = { ...state }; const day = now.toISOString().slice(0, 10); if (st.day !== day) { st.day = day; st.runsToday = 0; st.followRunsToday = 0; }
  if (st.issueId) {
    const iss = await j(`/issues/${st.issueId}`).catch(() => null);
    if (iss && iss.status === 'done') {
      const r = intake({ draftFile: st.draft, emailDir, suppressionFile: suppFile, allowed: st.cands ?? [], now: now.getTime(), tahap: st.mode === 'followup' ? 2 : 1, market: st.market ?? 'id' });
      log(`draf email selesai: ${r.accepted.length} masuk antrean, ${r.rejected.length} ditolak${r.rejected.length ? ' (' + r.rejected.slice(0, 3).map((x) => `${x.to}: ${x.alasan}`).join('; ') + ')' : ''}`);
      return { ...st, issueId: null, draft: null, cands: null, mode: null, market: null };
    }
    const age = (now - new Date(st.at)) / 60000;
    if (!iss || ['cancelled', 'blocked'].includes(iss.status) || age > ELANE.timeoutMin) {
      if (iss && !['done', 'cancelled'].includes(iss.status)) await j(`/issues/${st.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
      log(`draf email ${iss?.status ?? 'hilang'} / ${Math.round(age)} menit: dilepas`); return { ...st, issueId: null, draft: null, cands: null };
    }
    return st;
  }
  const queue = rl(path.join(emailDir, 'queue.jsonl'));
  // Follow up (tahap 2) didahulukan: hanya yang jatuh tempo, terbukti terkirim, kotak surat dicek SESUDAH jatuh tempo, belum membalas/WhatsApp.
  const mailSt = rd(path.join(emailDir, 'state.json'), {}); const due = dueFollowUps(queue, { nowMs: now.getTime(), contacts: rd(path.join(emailDir, 'contacts.json'), {}), mailboxCheckedAtMs: mailSt.mailboxCheckedAtMs ?? 0 });
  if (due.length && settings?.email_aktif === true && freeMemMB >= ELANE.minFreeMB && new Date(now.getTime() + 420 * 60000).getUTCHours() >= 5 && (st.followRunsToday ?? 0) < 2) {
    const agents = await j(`/companies/${company}/agents`); const ag = agents.find((a) => a.name === 'Prospek Maps dan WhatsApp');
    if (ag) {
      const items = due.slice(0, 4); const n = st.followRunsToday ?? 0; const draft = path.join(emailDir, `followup-${day}-${n + 1}.json`);
      const cur = await j(`/agents/${ag.id}`); if (['paused', 'error'].includes(cur.status)) await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} });
      const iss = await j(`/companies/${company}/issues`, { method: 'POST', body: { ...followUpTask({ draftPath: draft, items }), assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
      log(`follow up dibuat: ${items.length} alamat belum membalas`);
      return { ...st, issueId: iss.id, at: now.toISOString(), draft, mode: 'followup', cands: items.map((q) => q.to), followRunsToday: n + 1 };
    }
  }
  const dbAll = readDb(root); const supp = rd(suppFile, []);
  // Pasar yang dibuatkan draf: luar negeri didahulukan bila antreannya kurang dan ada kandidat (kuota luar negeri 50%); jika tidak, Indonesia.
  const abroadReady = queue.filter((q) => q.status === 'siap' && (q.market ?? 'id') !== 'id').length;
  const abroadMkt = ['eu', 'us'].map((m) => ({ m, c: pickEmailCandidates(dbAll, queue, supp, ELANE.need, m) })).find((x) => x.c.length);
  const market = abroadMkt && abroadReady < ELANE.minReadyAbroad ? abroadMkt.m : 'id';
  const candidates = market === 'id' ? pickEmailCandidates(dbAll, queue, supp, ELANE.need) : abroadMkt.c;
  const d = shouldStart({ st, ready: market === 'id' ? readyCount(queue, 'id') : abroadReady, candidates, freeMemMB, hourWib: new Date(now.getTime() + 420 * 60000).getUTCHours(), runsToday: st.runsToday ?? 0, enabled: settings?.email_aktif === true });
  if (!d.go) return st;
  const agents = await j(`/companies/${company}/agents`); const ag = agents.find((a) => a.name === 'Prospek Maps dan WhatsApp'); if (!ag) { log('agen Prospek Maps dan WhatsApp tidak ada'); return st; }
  const n = st.runsToday ?? 0; const draft = path.join(emailDir, `draft-${day}-${n + 1}.json`);
  const t = emailTask({ draftPath: draft, candidates, market });
  const cur = await j(`/agents/${ag.id}`); if (['paused', 'error'].includes(cur.status)) await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} });
  const iss = await j(`/companies/${company}/issues`, { method: 'POST', body: { ...t, assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
  log(`draf email dibuat: ${candidates.length} kandidat (antrean siap ${readyCount(queue)})`);
  return { ...st, issueId: iss.id, at: now.toISOString(), draft, runsToday: n + 1, cands: candidates.map((c) => c.email), market };
}
