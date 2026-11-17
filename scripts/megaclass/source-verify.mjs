// source-verify.mjs — verifikator sumber berbasis KODE (tanpa LLM, tanpa token). Murni: menerima HTML, mengembalikan vonis.
// Menutup celah "tanggal ditulis sendiri oleh Researcher": tanggal dibaca dari halaman, isi halaman dicocokkan dengan judul/ringkasan.
import { SOURCE_WINDOW_HOURS } from './research-core.mjs';

const DATE_TOLERANCE_H = 12;
const META_KEYS = ['article:published_time', 'og:article:published_time', 'datepublished', 'pubdate', 'publishdate', 'publish-date', 'date', 'dc.date', 'dc.date.issued', 'sailthru.date', 'parsely-pub-date'];
const PAYWALL = /(subscribe to (continue|read)|sign in to (continue|read)|log in to (continue|read)|berlangganan untuk (membaca|melanjutkan)|masuk untuk (membaca|melanjutkan)|enable javascript|please enable cookies)/i;
const STOP = new Set(['yang', 'dengan', 'untuk', 'dari', 'pada', 'dalam', 'akan', 'this', 'that', 'with', 'from', 'have', 'will', 'your', 'tidak', 'adalah', 'atau', 'juga', 'ini', 'itu']);

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');

/** Semua tanggal terbit yang ditemukan di halaman (ISO), urut dari yang paling meyakinkan. */
export function extractPublished(html) {
  const found = [];
  const add = (v) => { const t = Date.parse(String(v ?? '').trim()); if (Number.isFinite(t)) found.push(new Date(t).toISOString()); };
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0]; const key = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase(); const val = /content\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (key && val && META_KEYS.includes(key)) add(val);
  }
  for (const m of html.matchAll(/"datePublished"\s*:\s*"([^"]+)"/gi)) add(m[1]);
  for (const m of html.matchAll(/<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/gi)) add(m[1]);
  return found;
}

export function pageText(html) {
  return decode(html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().toLowerCase();
}

const tokens = (s) => [...new Set(String(s ?? '').toLowerCase().replace(/[^a-z0-9À-ɏ\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)))];

/** Proporsi kata kunci judul yang muncul di teks halaman (0..1). */
export function titleOverlap(judul, text) {
  const ks = tokens(judul); if (!ks.length) return 1;
  return ks.filter((k) => text.includes(k)).length / ks.length;
}

/**
 * Vonis satu kandidat terhadap halamannya. c: { judul, url, terbit, ringkasan }.
 * Hasil: { ok, errors[], terbit (ISO yang dipakai), tanggalTerverifikasi, pageDate }.
 * Aturan: halaman tak terbaca/paywall = tolak; judul tak cocok isi halaman = tolak; tanggal halaman beda >12 jam dari klaim = tolak
 * (dan tanggal halaman yang dipakai untuk jendela 7 hari); halaman tanpa tanggal = lolos tetapi ditandai tanggalTerverifikasi:false.
 */
export function verifyPage(c, html, nowMs = Date.now(), windowHours = SOURCE_WINDOW_HOURS) {
  const errors = []; const text = pageText(html ?? '');
  if (text.length < 400) errors.push('halaman hampir kosong / tidak bisa dibaca tanpa JavaScript');
  else if (PAYWALL.test(text.slice(0, 4000)) && text.length < 2500) errors.push('halaman paywall/login');
  if (!errors.length) { const ov = titleOverlap(c.judul, text); if (ov < 0.5) errors.push(`isi halaman tidak cocok dengan judul (${Math.round(ov * 100)}% kata kunci ditemukan)`); }
  const dates = extractPublished(html ?? ''); const claimed = Date.parse(c.terbit ?? '');
  let terbit = c.terbit; let pageDate = null; let tanggalTerverifikasi = false;
  if (dates.length) {
    pageDate = dates.find((d) => Number.isFinite(claimed) && Math.abs(Date.parse(d) - claimed) <= DATE_TOLERANCE_H * 3_600_000) ?? dates[0];
    if (Number.isFinite(claimed) && Math.abs(Date.parse(pageDate) - claimed) > DATE_TOLERANCE_H * 3_600_000) errors.push(`tanggal di halaman (${pageDate.slice(0, 16)}Z) berbeda dari klaim Researcher (${new Date(claimed).toISOString().slice(0, 16)}Z)`);
    const age = nowMs - Date.parse(pageDate);
    if (age > windowHours * 3_600_000) errors.push(`menurut halaman, berita terbit ${Math.round(age / 3_600_000)} jam lalu (batas ${windowHours} jam)`);
    terbit = pageDate; tanggalTerverifikasi = true;
  }
  return { ok: errors.length === 0, errors, terbit, tanggalTerverifikasi, pageDate };
}
