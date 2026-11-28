// Kirim draf artikel TERVERIFIKASI ke tabel articles situs sebagai status "review". Persetujuan dan penerbitan oleh database sesuai mode admin (auto approve = bawaan, atau minta persetujuan).
// Semua yang deterministik diisi kode (scripts/megaweb/core.mjs: slug, meta, status, penanda agen). Login memakai akun agen (RLS: hanya draft/review ber-ai_generated).
// Pakai: node scripts/marketing/push-draft.mjs <berkas.md> [--dry-run] [--run-id <id>]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildAgentPayload, wordCount } from '../megaweb/core.mjs';
import { pathToFileURL } from 'node:url';
import { proposeSchedule, twinSchedule } from './schedule.mjs';
import { enrichPayload } from './enrich.mjs';
import { humanize, fixPunctuation } from './humanize.mjs';
import { fabricationIssues, sourceIssues, fieldIssues } from './factcheck.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

// Metadata draf yang ditulis agen di dalam isi (front matter, "Meta Description:") tidak boleh tampil di halaman artikel.
const META_LABEL = String.raw`^[ \t]*(?:\*\*)?meta[ _-]?(?:description|title)(?:\*\*)?[ \t]*:(?:\*\*)?[ \t]*`;
const FRONT_LINE = /^\s*(?:---)?\s*$|^(?:\*\*)?(?:title|slug|meta[ _-]?(?:title|description)|(?:target|focus)[ _-]?keyword|keywords?|author|published[ _-]?date|date|status|ai_generated|category|lang)(?:\*\*)?[ \t]*:/i;

export function stripDraftMeta(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n')
    .replace(new RegExp(`${META_LABEL}\\n(?![ \\t]*\\n|#).*$`, 'gim'), '') // label sendirian, teksnya di baris berikut
    .replace(new RegExp(`${META_LABEL}.*$`, 'gim'), '')
    .split('\n');
  let i = 0; while (i < lines.length && FRONT_LINE.test(lines[i])) i++; // front matter hanya di awal isi
  return lines.slice(i).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Ringkasan = paragraf isi pertama yang cukup panjang, tanpa tanda markdown. */
export function excerptOf(content) {
  const para = content.split(/\n\n/).map((p) => p.trim()).find((p) => p && !p.startsWith('#') && !p.startsWith('-') && p.length > 60) ?? '';
  return para.replace(/[*_`>]/g, '').replace(/\s+/g, ' ').slice(0, 200);
}

// Murni: berkas markdown draf -> {title, excerpt, content}. Membuang blok JSON-LD, baris penulis/tanggal, dan penanda [perlu sumber] yang tersisa ditolak.
export function parseDraft(md) {
  let t = md.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/^\s*```json[\s\S]*?```\s*/i, '');
  const front = /^\s*---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(t); // blok front matter utuh, apa pun kuncinya
  if (front) t = t.slice(front[0].length);
  const h1 = /^#\s+(.+)$/m.exec(t);
  const title = (h1?.[1] ?? front?.[1].match(/^title:[ \t]*"?(.+?)"?[ \t]*$/m)?.[1] ?? '').trim(); // sebagian draf menaruh judul hanya di front matter
  if (!title) throw new Error('draf tanpa judul (H1 atau title di front matter)');
  t = stripDraftMeta(t.replace(/^#\s+.+$/m, '').replace(/^\*\*(Penulis|Tanggal|Target):\*\*.*$/gim, '').replace(/^\s*---\s*$/gm, ''));
  const open = (t.match(/\[perlu sumber[^\]]*\]/gi) ?? []).length;
  const urls = new Set(t.match(/https?:\/\/[^\s)>\]]+/g) ?? []).size;
  const draftFooter = /Menunggu review|pelengkapan sumber|Versi:\*\*\s*1\.0 \(Draft\)/i.test(t);
  const perHour = (t.match(/\/\s*jam\b/gi) ?? []).length;
  return { title, excerpt: excerptOf(t), content: t, openClaims: open, urls, draftFooter, perHour };
}

/** Murni: tebak bahasa isi artikel ('id' atau 'en') dari kata fungsi yang umum. Dipakai bila agen tidak menyebut --lang. */
export function detectLang(text) {
  const w = String(text ?? '').toLowerCase().match(/[a-z]+/g) ?? [];
  const id = new Set(['yang', 'dan', 'untuk', 'dengan', 'adalah', 'dalam', 'pada', 'ini', 'itu', 'anda', 'tidak', 'dari', 'akan', 'atau', 'bisa', 'agar', 'juga']);
  const en = new Set(['the', 'and', 'for', 'with', 'is', 'are', 'in', 'on', 'this', 'that', 'you', 'your', 'not', 'from', 'will', 'or', 'can', 'to', 'of']);
  let a = 0, b = 0; for (const x of w) { if (id.has(x)) a++; if (en.has(x)) b++; }
  return a > b ? 'id' : 'en';
}

if (process.argv[1]?.endsWith('push-draft.mjs')) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const dry = args.includes('--dry-run');
  const runId = args[args.indexOf('--run-id') + 1] && args.includes('--run-id') ? args[args.indexOf('--run-id') + 1] : `mkt-${Date.now()}`;
  if (!file) { console.error('Pakai: node scripts/marketing/push-draft.mjs <berkas.md> [--dry-run]'); process.exit(64); }
  const d = parseDraft(fs.readFileSync(path.resolve(ROOT, file), 'utf8'));
  if (d.openClaims > 0) { console.error(`DITOLAK: masih ada ${d.openClaims} klaim [perlu sumber]. Verifikasi dulu.`); process.exit(2); }
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const require = createRequire('D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json');
  const { createClient } = require('@supabase/supabase-js');
  const s = createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = await s.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD });
  if (login.error) { console.error('LOGIN GAGAL:', login.error.message); process.exit(1); }
  if (d.urls < 3) { console.error(`DITOLAK: hanya ${d.urls} URL sumber (minimal 3 URL penuh).`); process.exit(2); }
  if (d.draftFooter) { console.error('DITOLAK: masih ada sisa penanda draf (Menunggu review / pelengkapan sumber).'); process.exit(2); }
  if (d.perHour > 0) { console.error(`DITOLAK: ${d.perHour} tarif per jam tanpa bukti lokal; hapus atau sumberkan.`); process.exit(2); }
  const ex = await s.from('articles').select('id,slug,title,scheduled_at,focus_keyword,lang');
  if (ex.error) { console.error('baca slug gagal:', ex.error.message); process.exit(1); }
  // Dua bahasa: --lang id|en (default: ditebak dari isi) dan --twin-of <slug artikel asli> untuk versi terjemahan.
  const arg = (n) => (args.includes(n) && args[args.indexOf(n) + 1] && !args[args.indexOf(n) + 1].startsWith('--') ? args[args.indexOf(n) + 1] : null);
  const lang = arg('--lang') ?? detectLang(d.content);
  if (!['id', 'en'].includes(lang)) { console.error('DITOLAK: --lang harus id atau en.'); process.exit(2); }
  const twinSlug = arg('--twin-of'); let twinId = null;
  if (twinSlug) {
    const orig = (ex.data ?? []).find((x) => x.slug === twinSlug);
    if (!orig) { console.error(`DITOLAK: artikel asli "${twinSlug}" tidak ditemukan.`); process.exit(2); }
    if ((orig.lang ?? 'id') === lang) { console.error(`DITOLAK: kembaran harus beda bahasa dari aslinya (keduanya ${lang}).`); process.exit(2); }
    twinId = orig.id;
  }
  const dup = (ex.data ?? []).find((x) => String(x.title).trim().toLowerCase() === d.title.trim().toLowerCase());
  if (dup) { console.error(`DITOLAK: artikel berjudul sama sudah ada (/${dup.slug}); tidak membuat duplikat.`); process.exit(3); }
  const origRow = twinId ? (ex.data ?? []).find((x) => x.id === twinId) : null;
  const sched = (origRow && twinSchedule(origRow)) || proposeSchedule((ex.data ?? []).map((x) => x.scheduled_at)); // kembaran terbit bersama aslinya
  // Anti AI-slop: perbaikan mekanis tanda baca/emoji/nomor subjudul/tebal berlebihan oleh KODE; sisa pola (kata pengisi) dilaporkan.
  const hz = humanize(d.content);
  d.content = hz.content; d.excerpt = fixPunctuation(d.excerpt ?? '');
  d.title = fixPunctuation(d.title);
  console.log(`anti-slop: skor ${hz.before.score} -> ${hz.after.score}; sisa pengisi: ${hz.after.fillers.map((x) => x.phrase).join(', ') || 'tidak ada'}`);
  if (hz.after.score < 70 && !args.includes('--force')) { console.error(`DITOLAK anti-slop: skor ${hz.after.score} (< 70) setelah perbaikan mekanis. Tulis ulang tanpa kata pengisi: ${hz.after.fillers.map((x) => x.phrase).join(', ') || 'kurangi em dash, tebal, dan awalan titik dua'}.`); process.exit(2); }
  const { payload, check } = buildAgentPayload({ draft: { title: d.title, excerpt: d.excerpt, content: d.content }, runId, existingSlugs: (ex.data ?? []).map((x) => x.slug) });
  // Pengayaan: kode mengisi sumber/tautan internal/penulis/kategori; meta AI (kalau ada) divalidasi dulu.
  let rawMeta = null;
  try { rawMeta = JSON.parse(fs.readFileSync(path.resolve(ROOT, file) + '.meta.json', 'utf8')); } catch {}
  const enriched = enrichPayload(payload, { meta: rawMeta, existing: ex.data ?? [] });
  payload.lang = lang; if (twinId) payload.translation_of = twinId;
  Object.assign(payload, enriched, sched); // jadwal usulan dihitung kode; admin boleh mengubahnya saat menyetujui
  // Pagar anti-halusinasi dan kelengkapan field (tidak bisa dilewati --force): exit 2 = perbaiki isi, exit 4 = lengkapi data SEO.
  const prose = [payload.title, payload.meta_title, payload.meta_description, payload.content, ...(payload.faq ?? []).map((x) => x.a)].join('\n\n');
  const fields = fieldIssues(payload);
  const facts = [...fabricationIssues(prose), ...(await sourceIssues(payload, { slugs: (ex.data ?? []).map((x) => x.slug) })), ...fields.content];
  if (facts.length) { console.error(`DITOLAK mutu: ${facts.slice(0, 8).join('; ')}`); process.exit(2); }
  if (fields.meta.length) { console.error(`DITOLAK data SEO: ${fields.meta.join('; ')}`); process.exit(4); }
  // Gerbang cek-SEO: aturan yang sama dengan panel admin (lib/seoCheck.js situs). Tidak boleh ada cek berstatus "bad".
  const { seoChecks } = await import(pathToFileURL('D:/Website Megaclass/Mega-Class-Digital-Legacy/lib/seoCheck.js').href);
  const checks = seoChecks(payload);
  for (const c of checks) console.log(`  [${c.status.toUpperCase().padEnd(4)}] ${c.label}${c.detail ? ' — ' + c.detail : ''}`);
  const bad = checks.filter((c) => c.status === 'bad');
  if (bad.length && !args.includes('--force')) { console.error('DITOLAK cek SEO: ' + bad.map((c) => c.label).join('; ')); process.exit(2); }
  console.log(`meta AI: ${rawMeta ? 'dipakai (tervalidasi)' : 'tidak ada, memakai turunan kode'}`);
  if (!check.ok) { console.error('payload ditolak kode:', check.errors.join('; ')); process.exit(2); }
  console.log(`bahasa: ${lang}${twinId ? ` (kembaran dari ${twinSlug})` : ''}`);
  console.log(`judul: ${payload.title}\nslug: ${payload.slug}\nkata: ${wordCount(d.content)}\nstatus: ${payload.status} (terbit: ${payload.is_published})\njadwal usulan: ${sched.scheduled_at}\ntenggat persetujuan: ${sched.approval_deadline}`);
  if (dry) { console.log('DRY-RUN: tidak ada yang ditulis.'); process.exit(0); }
  const ins = await s.from('articles').insert(payload).select('id,slug,status').single();
  if (ins.error) { console.error('INSERT GAGAL:', ins.error.message); process.exit(1); }
  console.log('terkirim sebagai review:', JSON.stringify(ins.data));
}
