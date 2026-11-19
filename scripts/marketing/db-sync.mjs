#!/usr/bin/env node
// db-sync.mjs — kirim database perusahaan + laporan Marketing ke Supabase supaya tampil di admin situs (/admin/dashboard/marketing).
//   node scripts/marketing/db-sync.mjs [--dry-run]
// Login sebagai akun AGEN (RLS: hanya boleh menambah baris; tidak bisa membaca, menghapus, atau mengubah status kerja admin).
// Perusahaan: insert dengan "abaikan duplikat" pada kolom key. Laporan: ditambah hanya bila isinya berubah (sidik jari di state).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { buildOutreachRows } from './outreach-rows.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DB = path.join(ROOT, 'workspace/marketing/database'); const STATE = path.join(DB, 'sync-state.json');
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const txt = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { return null; } };
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');

/** Murni: baris JSONL perusahaan → baris tabel marketing_companies. */
export function toRow(c) {
  return { key: c.key, nama: c.nama, badan_usaha: c.badanUsaha ?? [], personil: c.personil ?? [], kategori: c.kategori ?? null, kota: c.kota ?? null, alamat: c.alamat ?? null, maps_url: c.mapsUrl ?? null, website: c.website ?? null,
    telepon: c.kontak?.telepon ?? [], whatsapp: c.kontak?.whatsapp ?? [], email: c.kontak?.email ?? [], sosial: c.kontak?.sosial ?? [], diambil_at: c.diambil ?? new Date().toISOString(), status: 'baru' };
}
/** Laporan yang dikirim: [{kind,title,body_md,data}] dari berkas lokal (yang ada saja). */
export function collectReports() {
  const R = [];
  const kons = txt(path.join(ROOT, 'reports/kpi/konsistensi-30hari.md')); if (kons) R.push({ kind: 'konsistensi', title: 'Konsistensi posting 30 hari', body_md: kons, data: {} });
  const gsc = rd(path.join(ROOT, 'workspace/marketing/seo/gsc-latest.json'), null); if (gsc?.ok) R.push({ kind: 'gsc', title: 'Google Search Console (28 hari)', body_md: '', data: gsc });
  const seoDir = path.join(ROOT, 'workspace/marketing/seo'); const au = fs.existsSync(seoDir) ? fs.readdirSync(seoDir).filter((f) => /^audit-.*\.md$/.test(f)).sort().pop() : null;
  if (au) R.push({ kind: 'audit-seo', title: `Audit SEO ${au.replace(/^audit-|\.md$/g, '')}`, body_md: txt(path.join(seoDir, au)), data: {} });
  const kpi = rd(path.join(ROOT, 'workspace/marketing/kpi/kpi-latest.json'), null); if (kpi?.kpis) { const { at: _at, ...stable } = kpi; R.push({ kind: 'kpi', title: 'KPI Marketing ' + kpi.asOfDay, body_md: '', data: stable }); } // tanpa 'at' agar sidik jari hanya berubah bila angka berubah
  // Cold reach tidak lagi laporan markdown: daftar email/WhatsApp ada di tabel marketing_outreach (lihat main).
  return R;
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const require = createRequire('D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json'); const { createClient } = require('@supabase/supabase-js');
  const rows = (txt(path.join(DB, 'perusahaan.jsonl')) ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map(toRow);
  const st = rd(STATE, { sent: [], reports: {} }); const sent = new Set(st.sent); const fresh = rows.filter((r) => !sent.has(r.key));
  const reports = collectReports().filter((r) => st.reports[r.kind] !== hash(r.body_md + JSON.stringify(r.data)));
  console.log(`perusahaan baru: ${fresh.length}; laporan berubah: ${reports.map((r) => r.kind).join(', ') || 'tidak ada'}`);
  if (dry) return;
  const s = createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = await s.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD }); if (login.error) throw new Error('login gagal: ' + login.error.message);
  // Pengaturan outreach dari admin situs → berkas lokal yang dibaca pengirim (canSendNow). Gagal baca = berkas lama tetap.
  const set = await s.from('marketing_settings').select('*').eq('id', 1).maybeSingle();
  if (set.data) { fs.mkdirSync(DB, { recursive: true }); fs.writeFileSync(path.join(ROOT, 'workspace/marketing/outreach-settings.json'), JSON.stringify({ ...set.data, syncedAt: new Date().toISOString() }, null, 1)); }
  if (fresh.length) { const r = await s.from('marketing_companies').insert(fresh); if (r.error) throw new Error('perusahaan: ' + r.error.message); st.sent = [...sent, ...fresh.map((x) => x.key)]; }
  for (const rep of reports) { const r = await s.from('marketing_reports').insert(rep); if (r.error) throw new Error(`laporan ${rep.kind}: ` + r.error.message); st.reports[rep.kind] = hash(rep.body_md + JSON.stringify(rep.data)); }
  // Daftar outreach (email + WhatsApp): hanya baris yang berubah sejak sinkron terakhir di-upsert menurut key.
  st.outreach = st.outreach ?? {}; const orows = buildOutreachRows(ROOT).filter((r) => st.outreach[r.key] !== hash(JSON.stringify(r)));
  for (let i = 0; i < orows.length; i += 50) {
    const part = orows.slice(i, i + 50).map((r) => ({ ...r, created_at: r.created_at ?? undefined, updated_at: new Date().toISOString() }));
    const r = await s.from('marketing_outreach').upsert(part, { onConflict: 'key' }); if (r.error) throw new Error('outreach: ' + r.error.message);
    for (const x of orows.slice(i, i + 50)) st.outreach[x.key] = hash(JSON.stringify(x));
  }
  fs.writeFileSync(STATE, JSON.stringify(st, null, 1)); console.log(`terkirim. baris outreach diperbarui: ${orows.length}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main().catch((e) => { console.error('db-sync galat: ' + e.message); process.exit(1); });
