// Pagar anti-halusinasi dan kelengkapan field artikel agen. KODE yang memutuskan, bukan LLM: artikel bisa tayang tanpa dibaca manusia.
// Dipakai push-draft.mjs. Logika murni kecuali pengambilan halaman (fetch disuntikkan agar bisa diuji).
import { wordCount } from '../megaweb/core.mjs';
import { countInternal } from './enrich.mjs';

const SITE = 'https://megaclassdigital.com';
const MAX_URLS = 20;

// Pola bukti karangan yang pernah lolos ke halaman terbit (audit 26 Nov 2026).
const FABRICATED = [
  [/surv(?:ei|ey)s?\s+informal|informal\s+surveys?/i, 'survei informal yang tidak ada'],
  [/audit\s+(?:website\s+)?gratis|free\s+(?:website\s+)?audit/i, 'tawaran "audit gratis" (dilarang owner)'],
  [/(?:klien|pelanggan)\s+(?:kami|umkm)[^.\n]{0,100}(?:melaporkan|mengalami|mencatat)/i, 'testimoni klien tanpa bukti'],
  [/(?:our|small business)\s+clients?[^.\n]{0,60}(?:reported|saw|experienced)/i, 'testimoni klien tanpa bukti'],
  [/contoh nyata\s*:|real(?:-life)? (?:example|case)\s*:|studi kasus (?:klien|umkm)/i, 'contoh/studi kasus diklaim nyata (pakai "Ilustrasi (angka andaian)")'],
  [/^##\s+(?:intro|pembuka|introduction|outro)\b/im, 'subjudul kerangka ("Intro"/"Pembuka") ikut tayang'],
];
const HYPOTHETICAL = /ilustrasi|andai|misalnya|bayangkan|contoh hitungan|illustrat|assum|for example|suppose|imagine|\bDP\b|uang muka|down ?payment|deposit|pelunasan|termin\b/i;
// Hanya kalimat bernada statistik yang wajib berbukti; ambang praktis (SLA 99,9%, "100% atas nama Anda") bukan klaim data.
const STATISTIC = /riset|studi|penelitian|data|surv[ei]|rata-rata|menurut|menunjukkan|laporan|benchmark|komisi|mencapai|research|stud(?:y|ies)|average|according|shows?|report|commission|reach(?:es)?/i;
const CONDITIONAL = /(?:jika|kalau|bila|apabila|if)|SLA|uptime/i; // saran/ambang, kecuali kalimatnya mengaku punya data
const CLAIMS_DATA = /riset|studi|penelitian|data|surv[ei]|menurut|research|stud(?:y|ies)|according/i;
const PCT = /(\d+(?:[.,]\d+)?)(?:\s*(?:%|persen|percent))?(?:\s*(?:-|–|sampai|hingga|to)\s*(\d+(?:[.,]\d+)?))?\s*(?:%|persen\b|percent\b)/gi;

const urlsIn = (s) => [...new Set((String(s).match(/https?:\/\/[^\s)>\]"]+/g) ?? []).map((u) => u.replace(/[.,;:]+$/, '')))];
const pctIn = (s) => [...String(s).matchAll(PCT)].flatMap((m) => [m[1], m[2]]).filter(Boolean).map((n) => n.replace(',', '.'));

export function fabricationIssues(text) {
  return FABRICATED.filter(([re]) => re.test(text)).map(([re, why]) => `${why}: "${String(text).match(re)[0].slice(0, 80)}"`);
}

/** Halaman: {state:'ok', text} | {state:'dead', why} | {state:'unknown'} (diblokir bot, PDF, lambat: tidak bisa dipastikan). */
export async function loadPage(url, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-check)' } });
    if ([404, 410, 521].includes(r.status)) return { state: 'dead', why: `HTTP ${r.status}` };
    if (!r.ok || !/text|html|json/i.test(r.headers.get('content-type') ?? 'text/html')) return { state: 'unknown' };
    const text = (await r.text()).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&#37;|&percnt;/g, '%');
    return { state: 'ok', text };
  } catch (e) {
    return ['ENOTFOUND', 'ECONNREFUSED'].includes(e?.cause?.code) ? { state: 'dead', why: e.cause.code } : { state: 'unknown' };
  }
}

const onPage = (text, n) => new RegExp(`(?<![\\d.,])${n.replace('.', '[.,]')}\\s*(?:%|percent|per cent|persen)`, 'i').test(text);

/** Tautan mati dan angka persen yang tidak ada di sumbernya. Contoh andaian dan termin pembayaran dikecualikan. */
export async function sourceIssues({ content, title = '', meta_title = '', meta_description = '', faq = [] }, { fetchImpl = fetch, slugs = [] } = {}) {
  const issues = [];
  const pages = new Map();
  const page = (u) => { if (!pages.has(u)) pages.set(u, loadPage(u, fetchImpl)); return pages.get(u); }; // janji disimpan: satu unduhan per alamat
  const internal = [...String(content).matchAll(/\]\((\/[^)\s#?]*)/g)].map((m) => SITE + m[1]);
  const artSlug = (u) => (u.startsWith(`${SITE}/artikel/`) ? u.slice(`${SITE}/artikel/`.length).replace(/\/$/, '') : null);
  const check = [...new Set([...urlsIn(content), ...internal])].filter((u) => !slugs.includes(artSlug(u))).slice(0, MAX_URLS); // artikel terjadwal belum terbit masih sah
  await Promise.all(check.map(async (u) => { const p = await page(u); if (p.state === 'dead') issues.push(`tautan mati (${p.why}): ${u}`); }));
  const proven = new Set();
  const unlinked = [];
  const blocks = String(content).split(/\n\s*\n/);
  for (let i = 0; i < blocks.length; i++) {
    if (HYPOTHETICAL.test(blocks[i]) || HYPOTHETICAL.test(blocks[i - 1] ?? '')) continue;
    for (const line of blocks[i].split('\n')) {
      const nums = pctIn(line);
      if (!nums.length) continue;
      const urls = urlsIn(line).filter((u) => !u.startsWith(SITE));
      if (!urls.length) { if (STATISTIC.test(line) && (!CONDITIONAL.test(line) || CLAIMS_DATA.test(line))) unlinked.push({ nums, line: line.trim() }); continue; }
      const loaded = await Promise.all(urls.map(page));
      const texts = loaded.filter((p) => p.state === 'ok').map((p) => p.text);
      for (const n of nums) {
        if (!texts.length || texts.some((t) => onPage(t, n))) proven.add(n); // sumber tak terbaca: diterima, tautannya sudah dicek hidup
        else issues.push(`angka ${n}% tidak ada di sumber yang dikutip (${urls[0]})`);
      }
    }
  }
  const cited = (await Promise.all(urlsIn(content).filter((u) => !u.startsWith(SITE)).slice(0, MAX_URLS).map(page))).filter((p) => p.state === 'ok').map((p) => p.text);
  for (const { nums, line } of unlinked) {
    const missing = [...new Set(nums.filter((n) => !proven.has(n) && !cited.some((t) => onPage(t, n))))];
    if (missing.length) issues.push(`statistik ${missing.join('/')}% tidak ada di sumber mana pun yang dikutip: "${line.slice(0, 90)}"`);
    for (const n of nums) if (!missing.includes(n)) proven.add(n);
  }
  const outside = [title, meta_title, meta_description, ...(faq ?? []).map((x) => `${x.q} ${x.a}`)].join('\n');
  for (const n of new Set(pctIn(outside))) {
    if (!proven.has(n)) issues.push(`judul/meta/FAQ memuat ${n}% yang tidak dibuktikan di isi`);
  }
  return [...new Set(issues)];
}

/** Kriteria minimal field (sama dengan panel cek SEO situs). `content` = perbaiki isi; `meta` = ulangi tahap data SEO. */
export function fieldIssues(p) {
  const content = [], meta = [];
  const len = (v) => String(v ?? '').trim().length;
  const words = wordCount(p.content ?? '');
  if (words < 800) content.push(`panjang ${words} kata (minimal 800)`);
  if ((String(p.content).match(/^##\s+\S/gm) ?? []).length < 3) content.push('subjudul H2 kurang dari 3');
  if (countInternal(p.content) < 3) content.push('tautan internal kurang dari 3');
  if ((p.sources ?? []).filter((x) => x?.url).length < 2) content.push('sumber rujukan kurang dari 2');
  for (const k of ['title', 'excerpt', 'category', 'author_name', 'lang']) if (!len(p[k])) content.push(`field ${k} kosong`);
  const mt = len(p.meta_title || p.title);
  if (mt < 30 || mt > 60) meta.push(`meta_title ${mt} karakter (30-60)`);
  const md = len(p.meta_description);
  if (md < 110 || md > 160) meta.push(`meta_description ${md} karakter (110-160)`);
  const kw = String(p.focus_keyword ?? '').trim().toLowerCase();
  if (!kw) meta.push('focus_keyword kosong');
  else if (!String(p.meta_title || p.title).toLowerCase().includes(kw)) meta.push('focus_keyword tidak ada di meta_title');
  if ((p.faq ?? []).filter((x) => x?.q && x?.a).length < 2) meta.push('FAQ kurang dari 2 pertanyaan');
  return { content, meta };
}
