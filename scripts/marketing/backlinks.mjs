#!/usr/bin/env node
// backlinks.mjs — buku besar backlink untuk megaclassdigital.com dan PEMERIKSA AKTIF: KODE memastikan tiap backlink benar-benar masih tertaut.
// Agen riset menambahkan calon lewat `add`; owner (atau jalur outreach) menandai `sent`; kode memeriksa halaman penautnya (`check`) dan
// mengubah status: target -> sent -> live | lost. Tidak ada LLM dan tidak ada pengiriman di sini.
//   node scripts/marketing/backlinks.mjs add <urlHalamanPenaut> [jenis] [alasan...]   -> calon baru (status target)
//   node scripts/marketing/backlinks.mjs mark <urlHalamanPenaut> sent|skip             -> tandai sudah diajukan / dilewati
//   node scripts/marketing/backlinks.mjs check                                          -> periksa semua yang sent/live/lost + sumber GSC
//   node scripts/marketing/backlinks.mjs status                                         -> ringkasan
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIR = path.join(ROOT, 'workspace/marketing/backlinks');
const FILE = path.join(DIR, 'ledger.json');
const SITE_RE = /^https?:\/\/(?:www\.)?megaclassdigital\.com(?:[\/?#]|$)/i;
const STATUSES = ['target', 'sent', 'live', 'lost', 'skip'];

/** Murni: tautan ke situs kita di dalam HTML halaman penaut -> [{href, anchor, rel, follow}]. */
export function findLinks(html) {
  const out = [];
  for (const m of String(html).matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = m[1]; const href = (/href=["']([^"']+)["']/i.exec(attrs) ?? [])[1]; if (!href || !SITE_RE.test(href)) continue;
    const rel = ((/rel=["']([^"']*)["']/i.exec(attrs) ?? [])[1] ?? '').toLowerCase();
    out.push({ href, anchor: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80), rel, follow: !/nofollow|ugc|sponsored/.test(rel) });
  }
  return out;
}

/** Murni: status baru dari hasil pemeriksaan. fetched = {ok, status, html}. */
export function nextStatus(item, fetched, now = new Date().toISOString()) {
  const base = { ...item, lastCheck: now };
  if (!fetched.ok) return { ...base, lastError: fetched.status ? `HTTP ${fetched.status}` : 'tidak terjangkau', failChecks: (item.failChecks ?? 0) + 1, status: item.status === 'live' && (item.failChecks ?? 0) + 1 >= 2 ? 'lost' : item.status }; // 1 kegagalan jaringan tidak langsung dianggap hilang
  const links = findLinks(fetched.html);
  if (links.length) return { ...base, status: 'live', links: links.slice(0, 3), follow: links.some((l) => l.follow), failChecks: 0, lastError: null, liveSince: item.liveSince ?? now };
  return { ...base, status: item.status === 'live' || item.status === 'lost' ? 'lost' : item.status, links: [], failChecks: 0, lastError: 'halaman terbuka tetapi tidak ada tautan ke megaclassdigital.com' };
}

export function summarize(items) {
  const by = Object.fromEntries(STATUSES.map((s) => [s, items.filter((i) => i.status === s).length]));
  const liveDomains = new Set(items.filter((i) => i.status === 'live').map((i) => new URL(i.url).hostname.replace(/^www\./, '')));
  return { total: items.length, ...by, domainAktif: liveDomains.size, dofollowAktif: items.filter((i) => i.status === 'live' && i.follow).length };
}

const rd = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { items: [] }; } };
const wr = (d) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 1)); };
const norm = (u) => String(u).trim().replace(/#.*$/, '');
const out = (o) => process.stdout.write(JSON.stringify(o, null, 1) + '\n');

async function fetchPage(url) {
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MegaClassBacklinkCheck)' } });
    return { ok: r.ok, status: r.status, html: r.ok ? await r.text() : '' };
  } catch { return { ok: false, status: 0, html: '' }; }
}

export async function check({ seedFromGsc = true } = {}) {
  const d = rd();
  if (seedFromGsc) { // situs penaut yang sudah dilaporkan Google: catat sebagai bukti tautan sumber (halaman penautnya tidak diberikan GSC, jadi diperiksa lewat beranda situs itu)
    try { const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'workspace/marketing/seo/gsc-audit.json'), 'utf8')); for (const s of g.links?.topLinkingSites ?? []) { const url = `https://${s.site}/`; if (!d.items.some((i) => new URL(i.url).hostname.replace(/^www\./, '') === s.site)) d.items.push({ url, kind: 'dari-gsc', reason: `Google melaporkan ${s.links} tautan dari situs ini`, status: 'sent', addedAt: new Date().toISOString() }); } } catch { /* belum ada audit */ }
  }
  let checked = 0;
  for (let n = 0; n < d.items.length; n++) {
    const it = d.items[n]; if (!['sent', 'live', 'lost'].includes(it.status)) continue;
    d.items[n] = nextStatus(it, await fetchPage(it.url)); checked++;
  }
  wr(d);
  const lost = d.items.filter((i) => i.status === 'lost').map((i) => i.url);
  const s = { diperiksa: checked, ...summarize(d.items), hilang: lost };
  fs.writeFileSync(path.join(DIR, 'summary.json'), JSON.stringify({ at: new Date().toISOString(), ...s }, null, 1));
  return s;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [cmd, a1, a2, ...rest] = process.argv.slice(2);
  if (cmd === 'add') {
    if (!/^https?:\/\//.test(a1 ?? '') || SITE_RE.test(a1)) out({ galat: 'beri URL halaman PENAUT (situs lain), bukan situs kita' });
    else { const d = rd(); const u = norm(a1); if (d.items.some((i) => norm(i.url) === u)) out({ ok: true, catatan: 'sudah ada' }); else { d.items.push({ url: u, kind: a2 ?? 'umum', reason: rest.join(' ').slice(0, 300), status: 'target', addedAt: new Date().toISOString() }); wr(d); out({ ok: true, ...summarize(d.items) }); } }
  } else if (cmd === 'mark') {
    const d = rd(); const it = d.items.find((i) => norm(i.url) === norm(a1 ?? '')); if (!it || !['sent', 'skip'].includes(a2)) out({ galat: 'pakai: mark <url yang sudah ada> sent|skip' }); else { it.status = a2; it.markedAt = new Date().toISOString(); wr(d); out({ ok: true, url: it.url, status: it.status }); }
  } else if (cmd === 'check') out(await check());
  else if (cmd === 'status') { const d = rd(); out({ ...summarize(d.items), daftar: d.items.map((i) => ({ url: i.url, kind: i.kind, status: i.status, follow: i.follow ?? null, lastCheck: i.lastCheck ?? null })) }); }
  else out({ galat: 'pakai: add | mark | check | status' });
}
