// rss-seed.mjs — kandidat awal berita IT dari feed RSS/Atom publik (KODE, bukan LLM). Tanggal terbit dibaca dari feed;
// Researcher tetap WAJIB membuka halaman dan KODE tetap memverifikasi tanggal di halaman (source-verify). Ini hanya menghemat pencarian.
import { SOURCE_WINDOW_HOURS } from './research-core.mjs';

export const FEEDS = Object.freeze([
  { nama: 'Cloudflare Blog', url: 'https://blog.cloudflare.com/rss/' },
  { nama: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { nama: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { nama: 'Search Engine Journal', url: 'https://www.searchenginejournal.com/feed/' },
  { nama: 'WordPress News', url: 'https://wordpress.org/news/feed/' },
  { nama: 'GitHub Changelog', url: 'https://github.blog/changelog/feed/' },
  { nama: 'detikInet', url: 'https://rss.detik.com/index.php/inet' },
  { nama: 'Kompas Tekno', url: 'https://tekno.kompas.com/feed' },
  { nama: 'CNN Indonesia Teknologi', url: 'https://www.cnnindonesia.com/teknologi/rss' },
  { nama: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { nama: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
]);

const AI_RE = /\b(openai|chatgpt|anthropic|claude|gemini|llm|gpt-?\d|copilot|deepseek|generative ai|artificial intelligence|kecerdasan buatan|\bAI\b)/i;
const unwrap = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
const tag = (block, name) => (block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i')) ?? [])[1];

/** Murni: parse RSS 2.0 / Atom menjadi item {judul,url,terbit(ISO),ringkasan}. */
export function parseFeed(xml) {
  const blocks = String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  return blocks.map((b) => {
    const link = (b.match(/<link[^>]*href=["']([^"']+)["']/i) ?? [])[1] ?? unwrap(tag(b, 'link'));
    const date = unwrap(tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? tag(b, 'dc:date'));
    const t = Date.parse(date);
    return { judul: unwrap(tag(b, 'title')), url: String(link ?? '').trim(), terbit: Number.isFinite(t) ? new Date(t).toISOString() : null, ringkasan: unwrap(tag(b, 'description') ?? tag(b, 'summary') ?? tag(b, 'content')).slice(0, 220) };
  }).filter((x) => x.judul && /^https:\/\//.test(x.url) && x.terbit);
}

/** Murni: pilih item segar (<= jendela), bukan topik AI, maks perFeed per sumber, terbaru dulu. */
export function pickFresh(items, nowMs = Date.now(), { perFeed = 4, windowHours = SOURCE_WINDOW_HOURS } = {}) {
  const out = []; const seen = new Set();
  for (const it of items.slice().sort((a, b) => Date.parse(b.terbit) - Date.parse(a.terbit))) {
    const age = nowMs - Date.parse(it.terbit);
    if (age < 0 || age > windowHours * 3_600_000 || AI_RE.test(`${it.judul} ${it.ringkasan}`) || seen.has(it.url)) continue;
    if (out.filter((o) => o.sumberNama === it.sumberNama).length >= perFeed) continue;
    seen.add(it.url); out.push(it);
  }
  return out;
}

export async function fetchSeed({ nowMs = Date.now(), feeds = FEEDS, timeoutMs = 8000, limit = 18 } = {}) {
  const all = await Promise.all(feeds.map(async (f) => {
    try {
      const r = await fetch(f.url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (compatible; feed-reader)' } });
      if (!r.ok) return [];
      return pickFresh(parseFeed(await r.text()).map((x) => ({ ...x, sumberNama: f.nama })), nowMs);
    } catch { return []; }
  }));
  return all.flat().sort((a, b) => Date.parse(b.terbit) - Date.parse(a.terbit)).slice(0, limit);
}

export function renderSeed(items) {
  if (!items?.length) return '';
  return ['KANDIDAT AWAL DARI FEED (terbit menurut feed ≤ jendela; TETAP buka halamannya dan ambil tanggal dari halaman; pilih yang bisa DIAJARKAN ke pemilik usaha, buang yang tidak relevan; boleh tambah dari pencarian):', ...items.map((x) => `- ${x.judul} — ${x.sumberNama}, ${x.terbit.slice(0, 16)}Z\n  ${x.url}`)].join('\n');
}
