// prospects-core.mjs — daftar prospek cold reach (logika MURNI, dites). WhatsApp = ujung tombak: semua sumber (web/direktori/Instagram, email, LinkedIn) bermuara ke nomor WhatsApp.
// Agen hanya MENGUSULKAN draf JSON; KODE yang memvalidasi, membuang duplikat/daftar tolak, dan menyimpan. Tidak ada pengiriman di sini.
import crypto from 'node:crypto';
import { SERVILE_RE, FLATTERY_RE, JARGON_RE } from './humanize.mjs';

const GREET_RE = /^(selamat (pagi|siang|sore|malam)|pagi|siang|sore|malam|permisi|pak|bu|bapak|ibu)[ ,]/i;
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
  if (t) t = /^(saya\s+)?farrel/i.test(t) ? 'Selamat siang Bapak/Ibu, saya ' + t.replace(/^(saya\s+)?/i, '') : 'Selamat siang Bapak/Ibu, ' + t;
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
/** Murni: validasi pesan WhatsApp pertama. Profesional, singkat (cepat dibalas), sesuai hasil riset, tidak monoton. Mengembalikan alasan penolakan atau null. */
export function validateWaMessage(pesan, { nama = '', temuan = '', others = [] } = {}) {
  const p = String(pesan ?? '').trim();
  if (p.length < 70 || p.length > 300) return 'pesanPertama harus 70-300 karakter (60-320 terlalu panjang untuk chat pertama; singkat supaya dibalas)';
  if (SERVILE_RE.test(p)) return 'nada chatbot/pelayan ("mau saya bantu", "boleh saya kirim", "salam kenal"): sampaikan pengamatan, bukan menawarkan bantuan';
  if (FLATTERY_RE.test(p)) return 'jangan membuka dengan pujian (terbaca pesan massal)';
  if (JARGON_RE.test(p)) return 'jargon pemasaran (conversion, online presence, optimalkan, solusi): pakai bahasa pemilik usaha';
  if ((p.match(/\?/g) ?? []).length !== 1) return 'harus tepat SATU pertanyaan ringan tentang situasi mereka';
  if (!/^(selamat (pagi|siang|sore|malam)|pagi|siang|sore|malam|permisi|pak|bu|bapak|ibu)[ ,]/i.test(p)) return 'mulai dengan salam waktu dan sapaan hormat ("Siang Pak", "Selamat pagi Bu"), bukan nama pengirim atau "Halo"';
  if (!/farrel/i.test(p)) return 'pesan wajib menyebut siapa pengirim (Farrel) karena penerima tidak mengenal nomor ini';
  if (/https?:\/\/\S+/i.test(p)) return 'pesanPertama tidak boleh memuat tautan (risiko diblokir)';
  if (/[—–…“”‘’!]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(p)) return 'tanda baca khas AI (tanda seru, em dash, elipsis, kutip lengkung, emoji)';
  if (/\bstop\b/i.test(p)) return 'tanpa "balas STOP" (terlihat seperti pesan massal)';
  if (!/mega class digital/i.test(p)) return 'pesan wajib menyebut Mega Class Digital';
  if (/(solusi terbaik|tidak dapat dipungkiri|di era digital|komprehensif|holistik|krusial)/i.test(p)) return 'kata pengisi khas AI';
  const key = new Set(words(temuan)); const hit = words(p).some((w) => key.has(w));
  const first = words(nama)[0]; if (!hit && !(first && p.toLowerCase().includes(first))) return 'pesan tidak menyebut temuan atau nama bisnis (tidak disesuaikan dengan target)';
  const mine = new Set(words(p));
  for (const o of others) { const t = new Set(words(o)); if (!t.size || !mine.size) continue; let n = 0; for (const w of mine) if (t.has(w)) n++; if (n / Math.min(mine.size, t.size) > 0.7) return 'terlalu mirip pesan lain (monoton)'; }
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
  'PESAN PERTAMA WHATSAPP. Kamu BUKAN chatbot layanan pelanggan yang menawarkan bantuan; kamu pemasar yang membuka percakapan dengan pemilik usaha yang tidak mengenal nomor ini. Bayangkan kamu penerimanya: yang kamu pikirkan "siapa ini, kenapa menghubungi saya, apa maunya, perlu dibalas tidak". Pesan harus menjawab tiga hal itu dalam 2 sampai 3 kalimat (70-300 karakter) dan membuat satu jawaban pendek terasa mudah dan wajar.',
  'SUSUNAN: mulai dengan salam waktu dan sapaan hormat ("Siang Pak", "Selamat pagi Bu"; "Halo" dan nama pengirim di awal dilarang), lalu (1) siapa kamu dalam satu klausa: "Saya Farrel dari Mega Class Digital" (kami membuat website dan sistem booking untuk usaha lokal; sebut hanya bila muat); (2) SATU pengamatan spesifik dan netral yang benar-benar kamu lihat (dari kolom temuan), dinyatakan sebagai fakta, mis. "info layanan Subur Oto di Google cuma satu halaman dan belum ada contoh hasil kerja"; (3) SATU pertanyaan pendek tentang situasi MEREKA yang pemiliknya tahu jawabannya tanpa berpikir, mis. "Sekarang yang tanya harga cat ulang dijawab lewat WhatsApp satu per satu ya?" atau "Siapa yang pegang website-nya sekarang?". Pertanyaan itu pembuka percakapan, bukan penawaran.',
  'CONTOH ARAH YANG BENAR (jangan disalin, tulis ulang untuk tiap target): "Siang Pak, saya Farrel dari Mega Class Digital. Saya cek Subur Oto di Google, info layanannya masih satu halaman dan belum ada contoh hasil kerja. Sekarang yang tanya harga cat ulang dijawab lewat WhatsApp satu per satu ya?"',
  'CONTOH YANG SALAH (inilah pesan lama kita): "Halo! Website kalian keren banget... Mau saya bantu bikin booking online? Balas STOP kalau tidak berkenan" (memuji dulu, menawarkan bantuan seperti bot, minta izin, emoji, jalan keluar STOP terbaca siaran massal).',
  'ATURAN KERAS: tepat SATU tanda tanya; tanpa pujian pembuka ("keren", "bagus banget"); tanpa "mau saya bantu", "boleh saya kirim", "salam kenal", "perkenalkan"; tanpa jargon (conversion, online presence, optimalkan, solusi); tanpa emoji, tanda seru, em dash, kutip lengkung, tautan, "balas STOP"; tanpa janji hasil atau angka yang tidak ada di temuan. AWALI setiap pesan PERSIS dengan "Selamat siang Bapak/Ibu," lalu lanjut ("Halo" dan nama pengirim di awal akan ditolak). Sapaan "Bapak/Ibu" atau nama usaha, nada mengikuti jenis usaha (klinik lebih formal, bengkel dan kafe lebih santai). Tiap pesan HARUS berbeda pembuka, urutan, dan penutup dari pesan lain di daftar.',
].join('\n');

/** Tugas tulis ulang pesan lama yang tidak lolos aturan baru. items = [{id,nama,kategori,kota,temuan,website,pesanLama}] */
export function rewriteTask({ draftPath, items }) {
  return {
    title: `Tulis ulang ${items.length} pesan WhatsApp pertama`,
    description: [
      'Pesan pertama berikut dibuat dengan aturan lama dan tidak lolos aturan baru. Tulis ulang SATU pesan baru untuk tiap prospek, berdasarkan temuannya (jangan menambah fakta baru yang tidak ada di temuan).',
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
