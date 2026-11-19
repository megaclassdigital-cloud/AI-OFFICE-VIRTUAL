#!/usr/bin/env node
// page-diagnosis.mjs — membedah halaman yang Google tolak indeks ("Di-crawl - saat ini tidak diindeks") dengan fakta dari HTML nyata:
// panjang isi, judul/meta, canonical, H1, tautan internal masuk/keluar, alt gambar, schema, dan kemiripan isi dengan halaman lain.
// KODE mengumpulkan fakta (tanpa LLM); agen SEO membaca hasilnya dan memutuskan perbaikan (lihat tugas site-audit).
//   node scripts/marketing/page-diagnosis.mjs [url ...]   -> tanpa argumen memakai URL dari audit GSC terakhir
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/seo');
const SITE = 'https://megaclassdigital.com';
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' ');
const text = (h) => strip(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();

/** Murni: fakta satu halaman dari HTML-nya. */
export function analyzeHtml(html, url) {
  const meta = (n) => (new RegExp(`<meta[^>]+(?:name|property)=["']${n}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html) ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${n}["']`, 'i').exec(html) ?? [])[1] ?? '';
  const art = /<article[\s\S]*?<\/article>/i.exec(html)?.[0] ?? /<main[\s\S]*?<\/main>/i.exec(html)?.[0] ?? html;
  const body = text(art);
  const links = [...strip(html).matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)].map((m) => m[1]);
  const abs = (l) => (l.startsWith('/') ? SITE + l : l);
  const internal = [...new Set(links.map(abs).filter((l) => l.startsWith(SITE)).map((l) => l.replace(/\/$/, '')))];
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => { try { const j = JSON.parse(m[1]); return [j].flat().map((x) => x['@type']).flat(); } catch { return []; } }).flat();
  return {
    url, title: (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) ?? [])[1]?.trim() ?? '', metaDescription: meta('description'), canonical: (/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(html) ?? [])[1] ?? '',
    robots: meta('robots'), htmlLang: (/<html[^>]*lang=["']([^"']+)["']/i.exec(html) ?? [])[1] ?? '', h1: (html.match(/<h1\b/gi) ?? []).length, h2: (html.match(/<h2\b/gi) ?? []).length,
    words: body ? body.split(' ').length : 0, internalLinksOut: internal.filter((l) => l !== url.replace(/\/$/, '')).length, internalOut: internal, images: imgs.length, imagesNoAlt: imgs.filter((i) => !/\balt=["'][^"']+["']/i.test(i)).length, schema: [...new Set(ld)], bodyText: body,
  };
}
const shingles = (s, n = 4) => { const w = s.toLowerCase().split(' '); const set = new Set(); for (let i = 0; i + n <= w.length; i++) set.add(w.slice(i, i + n).join(' ')); return set; };
/** Murni: kemiripan Jaccard 0..1 antara dua teks (4-kata). */
export function similarity(a, b) { const A = shingles(a), B = shingles(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); }

/** Murni: ubah fakta menjadi diagnosis berurut (penyebab yang paling mungkin dulu). */
export function diagnose(p, { inbound = 0, closest = null } = {}) {
  const d = [];
  if (p.words < 600) d.push({ sev: p.words < 350 ? 'tinggi' : 'sedang', cause: `Isi tipis: ${p.words} kata. Artikel yang diindeks biasanya jauh lebih panjang dan memberi jawaban tuntas.`, fix: 'Perdalam: contoh nyata, langkah, tabel perbandingan, FAQ; target 900+ kata tanpa pengisi.' });
  if (closest && closest.sim > 0.35) d.push({ sev: 'tinggi', cause: `Mirip ${Math.round(closest.sim * 100)}% dengan ${closest.url} (kanibalisasi/duplikat).`, fix: 'Bedakan sudut pandang, atau gabungkan lalu 301 satu ke yang lain.' });
  if (inbound < 3) d.push({ sev: inbound === 0 ? 'tinggi' : 'sedang', cause: `Hanya ${inbound} halaman lain yang menautkannya (sinyal penting rendah).`, fix: 'Tautkan dari beranda/hub artikel dan 3+ artikel terkait dengan teks jangkar deskriptif.' });
  if (!p.metaDescription || p.metaDescription.length < 80) d.push({ sev: 'sedang', cause: `Meta description ${p.metaDescription ? 'terlalu pendek' : 'kosong'}.`, fix: 'Tulis 130-160 karakter berisi kata kunci utama dan manfaat.' });
  if (p.h1 !== 1) d.push({ sev: 'sedang', cause: `Jumlah H1 = ${p.h1}.`, fix: 'Pakai tepat satu H1.' });
  if (p.imagesNoAlt > 0) d.push({ sev: 'rendah', cause: `${p.imagesNoAlt}/${p.images} gambar tanpa alt.`, fix: 'Isi alt deskriptif.' });
  if (!p.schema.some((s) => /Article|BlogPosting/i.test(s))) d.push({ sev: 'rendah', cause: 'Tidak ada schema Article.', fix: 'Tambahkan JSON-LD Article.' });
  if (/noindex/i.test(p.robots)) d.push({ sev: 'tinggi', cause: 'Meta robots noindex.', fix: 'Hapus noindex.' });
  if (p.canonical && p.canonical.replace(/\/$/, '') !== p.url.replace(/\/$/, '')) d.push({ sev: 'tinggi', cause: `Canonical menunjuk ke ${p.canonical}, bukan dirinya.`, fix: 'Samakan canonical dengan URL halaman.' });
  return d;
}

async function main() {
  let urls = process.argv.slice(2);
  if (!urls.length) { try { const s = JSON.parse(fs.readFileSync(path.join(DIR, 'gsc-audit.json'), 'utf8')); urls = (s.indexing?.reasonUrls ?? []).flatMap((r) => r.urls); } catch { /* belum ada audit */ } }
  if (!urls.length) { console.log(JSON.stringify({ galat: 'tidak ada URL; jalankan gsc-audit dulu atau beri URL' })); return; }
  const get = async (u) => { const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MegaClassAudit)' } }); return { status: r.status, final: r.url, html: await r.text() }; };
  const sm = await get(SITE + '/sitemap.xml').then((r) => [...r.html.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).catch(() => []);
  const all = [...new Set([...sm, ...urls])]; const pages = {};
  for (const u of all) { try { const r = await get(u); pages[u] = { ...analyzeHtml(r.html, u), status: r.status, redirectedTo: r.final !== u ? r.final : null }; } catch (e) { pages[u] = { url: u, error: String(e.message).slice(0, 80) }; } }
  const norm = (u) => u.replace(/\/$/, '');
  const out = urls.map((u) => {
    const p = pages[u]; if (!p || p.error) return { url: u, error: p?.error ?? 'tidak terambil' };
    const inbound = Object.values(pages).filter((q) => q.url !== u && !q.error && q.internalOut?.map(norm).includes(norm(u))).length;
    let closest = null; for (const q of Object.values(pages)) { if (q.url === u || q.error || !q.bodyText) continue; const sim = similarity(p.bodyText, q.bodyText); if (!closest || sim > closest.sim) closest = { url: q.url, sim: Number(sim.toFixed(2)) }; }
    const { bodyText, internalOut, ...facts } = p; void bodyText; void internalOut;
    return { ...facts, inbound, closest, diagnosis: diagnose(p, { inbound, closest }) };
  });
  const indexedRef = sm.filter((u) => !urls.includes(u)).slice(0, 12).map((u) => { const p = pages[u]; return p && !p.error ? { url: u, words: p.words, internalLinksOut: p.internalLinksOut, metaLen: p.metaDescription.length } : null; }).filter(Boolean);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'page-diagnosis.json'), JSON.stringify({ at: new Date().toISOString(), pages: out, pembandingTerindeks: indexedRef }, null, 1));
  const L = ['# Diagnosis halaman tidak terindeks', ''];
  for (const p of out) { L.push(`## ${p.url}`, p.error ? `- Galat: ${p.error}` : `- ${p.words} kata, ${p.internalLinksOut} tautan keluar, ${p.inbound} tautan masuk, meta ${p.metaDescription.length} karakter, mirip ${p.closest ? `${Math.round(p.closest.sim * 100)}% dgn ${p.closest.url}` : '-'}`); for (const x of p.diagnosis ?? []) L.push(`- [${x.sev}] ${x.cause} -> ${x.fix}`); L.push(''); }
  fs.writeFileSync(path.join(DIR, 'page-diagnosis.md'), L.join('\n'));
  console.log(L.join('\n'));
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
