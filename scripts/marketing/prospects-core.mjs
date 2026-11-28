// prospects-core.mjs — daftar prospek cold reach (logika MURNI, dites). WhatsApp = ujung tombak: semua sumber (web/direktori/Instagram, email, LinkedIn) bermuara ke nomor WhatsApp.
// Agen hanya MENGUSULKAN draf JSON; KODE yang memvalidasi, membuang duplikat/daftar tolak, dan menyimpan. Tidak ada pengiriman di sini.
import crypto from 'node:crypto';
import { BOT_RE, JUDGE_RE, OBSERVATION_RE, FLATTERY_RE, JARGON_RE } from './humanize.mjs';

/**
 * Perbaikan MEKANIS pesan WA sebelum validasi (agen sering lupa): emoji, tanda seru, tanda pisah panjang, kutip lengkung, elipsis, dan salam pembuka.
 * Isi (nada, tawaran, pertanyaan) tidak disentuh; yang bermasalah dari sisi isi tetap ditolak validator.
 */
export function cleanWaText(s) {
  let t = String(s ?? '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s*[—–]\s*/g, ', ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '.').replace(/!+/g, '.')
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\.{2,}/g, '.').replace(/,\s*,/g, ',').replace(/[ \t]+/g, ' ').trim();
  t = t.replace(/^(halo|hai|hi)[\s,.]*/i, '');
  // Seragamkan salam: tanpa menebak gender ("Pak"/"Bu" saja diganti "Bapak/Ibu"); waktu salam final diatur saat kirim (greetNow).
  t = t.replace(/^(selamat\s+)?(pagi|siang|sore|malam)?[\s,]*(pak|bu|bapak|ibu)(\s*\/\s*(bu|ibu|pak|bapak))?[\s,]+/i, '').replace(/^(selamat\s+)?(pagi|siang|sore|malam)[\s,]+/i, '');
  // Salam dobel ("Salam Pak,") atau nama usaha yang diselipkan sebelum perkenalan ("Driz, saya Farrel") dibuang.
  t = t.replace(/^salam[^,.]{0,20},\s*/i, '').replace(/^[^,.?]{2,40},\s*(?=saya\s+farrel)/i, '');
  t = t.replace(/\b(nggak|enggak|gak)\b/gi, 'tidak').replace(/\bgimana\b/gi, 'bagaimana').replace(/\budah\b/gi, 'sudah').replace(/\bkalo\b/gi, 'kalau');
  const intro = /^(perkenalkan[,\s]*)?(saya\s+)?(?=farrel)/i;
  if (t) t = intro.test(t) ? 'Selamat siang Bapak/Ibu, perkenalkan saya ' + t.replace(intro, '') : 'Selamat siang Bapak/Ibu, ' + t;
  return t;
}

/** Normalisasi nomor Indonesia ke format 62xxxxxxxxxx; null bila bukan nomor seluler yang masuk akal. */
export function normalizeWa(raw) {
  let d = String(raw ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{8,12}$/.test(d) ? d : null;
}
export const prospectId = (wa) => 'p_' + crypto.createHash('sha1').update(wa).digest('hex').slice(0, 10);

const WA_STOP_WORDS = new Set(['yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'ini', 'itu', 'ada', 'belum', 'tidak', 'anda', 'kami', 'saya', 'situs', 'website', 'halaman']);
const words = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !WA_STOP_WORDS.has(w));
const INFORMAL_RE = /\b(nggak|enggak|gak|gimana|gitu|udah|kalo)\b/i;
const FOREIGN_RE = /\b(follow[- ]?up|real[- ]?time|live ?chat|customer support|handle|di-?handle|traffic|platform|solid|sorting|crm|seo|self[- ]?service|mobile|leads?)\b/i;
const UNPROVEN_RE = /\b(keluar cepat|sering (keluar|pergi|kabur)|tidak (ketemu|menemukan)|kehilangan (pelanggan|calon|pembeli))\b/i;
/** Murni: cacat bahasa yang muncul di pesan terkirim (evaluasi 26 Nov 2026). Mengembalikan alasan atau null. */
function languageIssue(p, nama) {
  if (!/^[^,]+,\s*perkenalkan,? saya farrel/i.test(p)) return 'setelah salam: "perkenalkan saya Farrel dari Mega Class Digital" (tanpa salam kedua)';
  const plain = nama ? p.split(nama).join(' ') : p;
  if (INFORMAL_RE.test(plain)) return 'bahasa harus baku dan santun: "tidak", "bagaimana", "sudah" (bukan nggak, gimana, udah)';
  if (FOREIGN_RE.test(plain)) return 'istilah Inggris yang tidak perlu (follow up, traffic, live chat, handle, platform): pakai bahasa Indonesia sehari-hari';
  if (/\b(bapak|ibu|pak|bu)\b/i.test(plain.replace(/^[^,]*,/, '').replace(/bapak\s*\/\s*ibu|ibu rumah tangga/gi, ''))) return 'jangan menebak gender: tulis "Bapak/Ibu", bukan "Bapak" atau "Ibu" saja';
  if (UNPROVEN_RE.test(plain)) return 'klaim yang tidak bisa kamu buktikan (perilaku pengunjung, hasil pencarian): tulis hanya yang terlihat di halaman mereka';
  const sentences = p.split(/(?<=[.?])\s+/);
  if (sentences.some((s) => /\?\s*$/.test(s) && /^yang\b/i.test(s))) return 'pertanyaan tidak boleh diawali "Yang ..." (kalimat rancu): mulai dengan subjek yang jelas';
  if (sentences.some((s) => s.split(/\s+/).length > 25)) return 'kalimat terlalu panjang (maksimal 25 kata): pecah jadi dua';
  return null;
}
const INTRO_WORDS = new Set(['sempat', 'membuka', 'melihat', 'mampir', 'mengunjungi']);
/** Murni: validasi pesan WhatsApp pertama. Profesional, singkat (cepat dibalas), sesuai hasil riset, tidak monoton. Mengembalikan alasan penolakan atau null. */
export function validateWaMessage(pesan, { nama = '', temuan = '', others = [] } = {}) {
  const p = String(pesan ?? '').trim();
  if (p.length < 200 || p.length > 450) return 'pesanPertama harus 200-450 karakter';
  if (BOT_RE.test(p)) return 'nada chatbot ("mau saya bantu", "apakah tertarik", "salam kenal")';
  if (FLATTERY_RE.test(p)) return 'jangan membuka dengan pujian (terbaca pesan massal)';
  if (JARGON_RE.test(p)) return 'jargon pemasaran (conversion, online presence, optimalkan, solusi): pakai bahasa pemilik usaha';
  if ((p.match(/\?/g) ?? []).length !== 1) return 'harus tepat SATU pertanyaan: minta izin mengirim contoh';
  if (!/^selamat (pagi|siang|sore|malam)[ ,]/i.test(p)) return 'mulai dengan salam waktu dan "Bapak/Ibu"';
  if (!/farrel/i.test(p)) return 'pesan wajib menyebut siapa pengirim (Farrel) karena penerima tidak mengenal nomor ini';
  if (/https?:\/\/\S+/i.test(p)) return 'pesanPertama tidak boleh memuat tautan (risiko diblokir)';
  if (/[—–…“”‘’!]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(p)) return 'tanda baca khas AI (tanda seru, em dash, elipsis, kutip lengkung, emoji)';
  if (/\bstop\b/i.test(p)) return 'tanpa "balas STOP" (terlihat seperti pesan massal)';
  if (!/mega class digital/i.test(p)) return 'pesan wajib menyebut Mega Class Digital';
  if (/(solusi terbaik|tidak dapat dipungkiri|di era digital|komprehensif|holistik|krusial)/i.test(p)) return 'kata pengisi khas AI';
  const flaw = languageIssue(p, String(nama).trim()); if (flaw) return flaw;
  if (!/mohon maaf mengganggu/i.test(p)) return 'wajib "Mohon maaf mengganggu waktunya."';
  if (!/\bkami (membantu|membuat)\b/i.test(p)) return 'wajib satu kalimat apa yang kami kerjakan ("Kami membantu ... membuat website ...")';
  const seen = p.match(OBSERVATION_RE)?.[0]; if (!seen) return 'pengamatan ditulis sebagai "Saya sempat membuka ... dan melihat ..."';
  if (JUDGE_RE.test(nama ? seen.split(nama).join(' ') : seen)) return 'pengamatan harus netral, tanpa menilai kekurangan (masih, belum, hanya, tidak bisa, manual)';
  if (!/(kalau|jika|bila) berkenan[^.?]*\?/i.test(p)) return 'pertanyaan harus minta izin: "Kalau berkenan, boleh saya kirimkan contoh tampilannya?"';
  if (!/tidak (apa-apa|masalah)/i.test(p)) return 'tutup dengan ruang menolak: "Jika belum diperlukan, tidak apa-apa."';
  const key = new Set(words(temuan)); const hit = words(seen).some((w) => key.has(w));
  const first = words(nama)[0]; if (!hit && !(first && seen.toLowerCase().includes(first))) return 'pengamatan tidak menyebut temuan atau nama bisnis (tidak disesuaikan dengan target)';
  // Bingkai sopan memang sama di semua pesan; yang harus berbeda adalah pengamatannya.
  const own = (s) => new Set(words(String(s ?? '').match(OBSERVATION_RE)?.[0]).filter((w) => !INTRO_WORDS.has(w)));
  const mine = own(p);
  for (const o of others) { const t = own(o); if (!t.size || !mine.size) continue; let n = 0; for (const w of mine) if (t.has(w)) n++; if (n / Math.min(mine.size, t.size) > 0.8) return 'pengamatan terlalu mirip pesan lain (monoton)'; }
  return null;
}

export const MAX_PER_DRAFT = 10;
export function validateDraft(draft, { suppression = [], existing = [] } = {}) {
  const accepted = []; const rejected = [];
  const seen = new Set([...existing.map((p) => p.wa)]); const supp = new Set(suppression);
  const list = Array.isArray(draft?.prospects) ? draft.prospects : null;
  if (!list) return { accepted, rejected: [{ nama: '(draf)', alasan: 'draf tanpa array "prospects"' }], ok: false };
  for (const p of list.slice(0, MAX_PER_DRAFT)) {
    const nama = String(p?.nama ?? '').trim(); const bad = (alasan) => rejected.push({ nama: nama || '(tanpa nama)', alasan });
    if (nama.length < 2) { bad('nama kosong'); continue; }
    const wa = normalizeWa(p.whatsapp); if (!wa) { bad('nomor WhatsApp tidak valid (wajib seluler Indonesia)'); continue; }
    if (supp.has(wa)) { bad('nomor ada di daftar tolak'); continue; }
    if (seen.has(wa)) { bad('duplikat nomor'); continue; }
    if (!/^https:\/\/[^\s]+\.[^\s]+/.test(String(p.sumberUrl ?? ''))) { bad('sumberUrl wajib https dan sah'); continue; }
    const temuan = String(p.temuan ?? '').trim(); if (temuan.length < 20) { bad('temuan terlalu pendek (wajib spesifik, min 20 karakter)'); continue; }
    const pesan = cleanWaText(p.pesanPertama);
    const why = validateWaMessage(pesan, { nama, temuan, others: [...existing.map((x) => x.pesanPertama), ...accepted.map((x) => x.pesanPertama)] }); if (why) { bad(why); continue; }
    seen.add(wa);
    accepted.push({ id: prospectId(wa), nama, kategori: String(p.kategori ?? '').slice(0, 60), kota: String(p.kota ?? '').slice(0, 60), wa, website: /^https?:\/\//.test(p.website ?? '') ? p.website : null, temuan: temuan.slice(0, 300), sumberUrl: p.sumberUrl, pesanPertama: pesan, source: String(p.source ?? 'web').slice(0, 20), status: 'siap' });
  }
  return { accepted, rejected, ok: accepted.length > 0 };
}

/** Prospek berikutnya yang boleh dikirim: status 'siap', tidak di daftar tolak; urut tertua dulu. */
export function pickNext(prospects, suppression = []) {
  const supp = new Set(suppression);
  return prospects.filter((p) => p.status === 'siap' && !supp.has(p.wa)).sort((a, b) => String(a.addedAt ?? '').localeCompare(String(b.addedAt ?? '')))[0] ?? null;
}
export const readyCount = (prospects, suppression = []) => { const s = new Set(suppression); return prospects.filter((p) => p.status === 'siap' && !s.has(p.wa)).length; }

/** Konsolidasi: gabungkan rekaman dari banyak sumber untuk nomor yang sama (nomor = kunci; sumber digabung, status tertinggi menang). */
const RANK = { siap: 1, terkirim: 2, dibalas: 3, panas: 4, tolak: 5 };
export function consolidate(records) {
  const by = new Map();
  for (const r of records) {
    const cur = by.get(r.wa);
    if (!cur) { by.set(r.wa, { ...r, sources: [r.source] }); continue; }
    cur.sources = [...new Set([...cur.sources, r.source])];
    if ((RANK[r.status] ?? 0) > (RANK[cur.status] ?? 0)) cur.status = r.status;
    cur.temuan = cur.temuan.length >= r.temuan.length ? cur.temuan : r.temuan;
  }
  return [...by.values()];
}

export const WA_MESSAGE_RULES = [
  "PESAN PERTAMA WHATSAPP. Penerimanya pemilik usaha yang tidak mengenal nomor ini. Nada: sales yang sopan dan rendah hati, bukan auditor yang menunjuk kekurangan. 200-450 karakter, 6 kalimat dengan urutan tetap:",
  "(1) \"Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital.\" (2) \"Mohon maaf mengganggu waktunya.\" (3) \"Kami membantu <jenis usaha mereka> membuat <website/booking/pendaftaran yang relevan>.\" (4) \"Saya sempat membuka halaman <nama usaha> dan melihat <satu hal yang benar-benar terlihat>.\" (5) \"Kalau berkenan, boleh saya kirimkan contoh tampilannya?\" (6) \"Jika belum diperlukan, tidak apa-apa.\"",
  "CONTOH ARAH (jangan disalin isinya): \"Selamat siang Bapak/Ibu, perkenalkan saya Farrel dari Mega Class Digital. Mohon maaf mengganggu waktunya. Kami membantu lembaga les membuat website pendaftaran siswa. Saya sempat membuka halaman Brightson dan melihat pendaftaran dilakukan lewat WhatsApp. Kalau berkenan, boleh saya kirimkan contoh tampilannya? Jika belum diperlukan, tidak apa-apa.\"",
  "KALIMAT PENGAMATAN: fakta netral yang terlihat, TANPA menilai atau menebak masalah. Dilarang: masih, belum, hanya, harus, tidak ada, tidak bisa, manual, satu per satu, rusak, lambat. Dilarang menebak akibat (calon pelanggan pergi, batal, kesulitan). Kalau temuan berbunyi negatif, tulis sisi faktanya saja (mis. temuan \"belum punya website\" menjadi \"informasi usaha dibagikan lewat Instagram\").",
  "BAHASA: Indonesia baku yang santun dan mudah. Istilah Inggris dilarang kecuali website, online, booking, WhatsApp, Instagram. Maksimal 25 kata per kalimat.",
  "ATURAN KERAS: tepat SATU tanda tanya (kalimat 5); sapaan hanya \"Bapak/Ibu\"; tanpa pujian, tanpa \"mau saya bantu\", \"apakah tertarik\", \"salam kenal\"; tanpa jargon pemasaran, emoji, tanda seru, em dash, kutip lengkung, tautan, \"balas STOP\"; tanpa klaim atau angka di luar temuan. Kalimat 3 dan 4 HARUS disesuaikan dengan usaha masing-masing.",
].join('\n');

/** Tugas tulis ulang pesan lama yang tidak lolos aturan baru. items = [{id,nama,kategori,kota,temuan,website,pesanLama}] */
export function rewriteTask({ draftPath, items }) {
  return {
    title: `Tulis ulang ${items.length} pesan WhatsApp pertama`,
    description: [
      'Pesan pertama berikut dibuat dengan aturan lama (terlalu kaku dan menilai kekurangan). Tulis ulang SATU pesan baru untuk tiap prospek dengan urutan di bawah, berdasarkan temuannya yang diubah menjadi pengamatan netral (jangan menambah fakta baru).',
      ...items.map((x, i) => `${i + 1}. id ${x.id} | ${x.nama} | ${x.kategori} ${x.kota} | temuan: ${x.temuan} | pesan lama: ${x.pesanLama}`),
      WA_MESSAGE_RULES,
      `Tulis berkas ${draftPath} (UTF-8): {"rewrites":[{"id":"<id prospek>","pesanPertama":"<pesan baru>"}]}. BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.`,
    ].join('\n'),
  };
}

/** Prospek berstatus siap yang pesannya tidak lolos validator baru. */
export function needRewrite(prospects, n = 6) {
  const out = [];
  prospects.forEach((p, i) => { if (p.status === 'siap' && validateWaMessage(p.pesanPertama, { nama: p.nama, temuan: p.temuan, others: prospects.slice(0, i).map((x) => x.pesanPertama) })) out.push({ id: p.id, nama: p.nama, kategori: p.kategori, kota: p.kota, temuan: p.temuan, website: p.website, pesanLama: p.pesanPertama }); });
  return out.slice(0, n);
}

/** Murni: terapkan hasil tulis ulang yang lolos validator ke daftar prospek. Mengembalikan { prospects, accepted:[id], rejected:[{id,alasan}] }. */
export function applyRewrites(prospects, draft) {
  const accepted = []; const rejected = []; const by = new Map(prospects.map((p) => [p.id, p]));
  const list = Array.isArray(draft?.rewrites) ? draft.rewrites : [];
  const next = prospects.map((p) => ({ ...p }));
  for (const r of list) {
    const idx = next.findIndex((p) => p.id === r?.id); if (idx < 0 || !by.has(r.id)) { rejected.push({ id: r?.id, alasan: 'id tidak dikenal' }); continue; }
    const p = next[idx]; const msg = cleanWaText(r.pesanPertama);
    const why = validateWaMessage(msg, { nama: p.nama, temuan: p.temuan, others: next.filter((x, j) => j !== idx).map((x) => x.pesanPertama) });
    if (why) { rejected.push({ id: p.id, alasan: why }); continue; }
    next[idx] = { ...p, pesanLama: p.pesanPertama, pesanPertama: msg }; accepted.push(p.id);
  }
  return { prospects: next, accepted, rejected };
}

export function researchTask({ draftPath, kota, kategori, need = 5, candidates = [] }) {
  const fromDb = candidates.length ? [
    'KANDIDAT DARI DATABASE INTERNAL (kode sudah memilih; nomor WhatsApp berasal dari halaman publik bisnis itu sendiri). Prioritaskan mereka, jangan mencari dari nol:',
    ...candidates.map((c, i) => `${i + 1}. ${c.nama} | ${c.kategori} | ${c.kota} | WhatsApp ${c.whatsapp} | situs: ${c.website ?? 'tidak ada'}${c.personil.length ? ' | personil: ' + c.personil.join(', ') : ''}`),
    'Untuk tiap kandidat: BUKA situsnya (browse.mjs open), temukan masalah spesifik yang benar-benar terlihat, lalu tulis pesan pertamanya. Isi "whatsapp" dengan nomor di atas dan "sumberUrl" dengan URL situs/halaman tempat bisnis itu terlihat. Kandidat tanpa temuan nyata: lewati, jangan mengarang. Kalau kandidat kurang dari kebutuhan, baru cari tambahan.',
  ] : [];
  return {
    title: `Riset ${need} prospek WhatsApp (${kategori}, ${kota})`,
    description: [
      ...fromDb,
      `Cari ${need} bisnis lokal Indonesia di ${kota} (kategori: ${kategori}) yang jelas butuh website atau sistem digital, dan yang NOMOR WHATSAPP-nya tercantum publik di halaman resmi/profil bisnis mereka.`,
      'ATURAN: pakai alat browser (node D:/AI-Memory/AI-Agent-Office/scripts/marketing/browse.mjs search "<kueri>" lalu open <url>) dan BUKA halamannya; dilarang scraping Google Maps atau mengotomasi akun apa pun. Ambil nomor HANYA dari halaman publik bisnis itu sendiri (situs, bio Instagram bisnis, direktori publik). Tanpa nomor yang terlihat = buang. Jangan menebak nomor.',
      'TEMUAN wajib spesifik dan benar-benar kamu lihat (mis. "situs tidak mobile-friendly", "belum punya website, hanya Instagram", "form kontak rusak"). Jangan mengarang.',
      WA_MESSAGE_RULES,
      `Tulis berkas ${draftPath} (UTF-8): {"prospects":[{"nama","kategori","kota","whatsapp","website"(boleh null),"temuan","sumberUrl"(https halaman tempat nomor terlihat),"pesanPertama","source":"web"}]}.`,
      'BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.',
    ].join('\n'),
  };
}
