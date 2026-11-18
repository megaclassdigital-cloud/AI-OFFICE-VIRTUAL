// prospects-core.mjs — daftar prospek cold reach (logika MURNI, dites). WhatsApp = ujung tombak: semua sumber (web/direktori/Instagram, email, LinkedIn) bermuara ke nomor WhatsApp.
// Agen hanya MENGUSULKAN draf JSON; KODE yang memvalidasi, membuang duplikat/daftar tolak, dan menyimpan. Tidak ada pengiriman di sini.
import crypto from 'node:crypto';

/** Normalisasi nomor Indonesia ke format 62xxxxxxxxxx; null bila bukan nomor seluler yang masuk akal. */
export function normalizeWa(raw) {
  let d = String(raw ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{8,12}$/.test(d) ? d : null;
}
export const prospectId = (wa) => 'p_' + crypto.createHash('sha1').update(wa).digest('hex').slice(0, 10);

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
    const pesan = String(p.pesanPertama ?? '').trim();
    if (pesan.length < 40 || pesan.length > 400) { bad('pesanPertama harus 40-400 karakter'); continue; }
    if (!/\bstop\b/i.test(pesan)) { bad('pesanPertama wajib memuat jalan keluar ("balas STOP")'); continue; }
    if (/https?:\/\/\S+/i.test(pesan)) { bad('pesanPertama tidak boleh memuat tautan (risiko diblokir)'); continue; }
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
      'PESAN PERTAMA: 40-400 karakter, ramah, sebut temuan spesifik, tanya izin untuk berbagi saran singkat, tanpa tautan, wajib memuat "balas STOP kalau tidak berkenan". Bahasa Indonesia santai-sopan.',
      `Tulis berkas ${draftPath} (UTF-8): {"prospects":[{"nama","kategori","kota","whatsapp","website"(boleh null),"temuan","sumberUrl"(https halaman tempat nomor terlihat),"pesanPertama","source":"web"}]}.`,
      'BACA ULANG berkasnya, lalu panggil done sekali. KODE memvalidasi dan membuang yang tidak sah; kamu tidak mengirim apa pun.',
    ].join('\n'),
  };
}
