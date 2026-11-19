#!/usr/bin/env node
// kpi.mjs — KPI Marketing Mega Class Digital: lead dan traffic situs, dengan target yang NAIK OTOMATIS. KODE murni, tanpa LLM.
// Lead = klik tombol WhatsApp di situs (tabel wa_clicks; tidak ada form) + balasan cold reach WhatsApp/email + lead Mega yang dicatat owner.
// Target dinilai per periode tertutup (lead: blok 3 hari; Google: minggu, karena Search Console harian terlalu tipis). Bila target tercapai
// `raiseAfter` periode BERTURUT-TURUT, target naik (x1,5, minimal +1) dan hitungan mulai lagi. Target tidak pernah turun otomatis.
//   node scripts/marketing/kpi.mjs tick     -> hitung ulang, simpan kpi-state.json dan kpi-latest.json (dikirim ke admin situs oleh db-sync)
//   node scripts/marketing/kpi.mjs status   -> cetak kpi-latest.json
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'workspace', 'marketing', 'kpi');
const DAY = 86400000; const WIB = 7 * 3600e3;

export const CONFIG = Object.freeze({ raiseAfter: 2, raiseFactor: 1.5 });
export const KPIS = Object.freeze([
  { id: 'leads', label: 'Lead (semua jalur)', period: 'p3', initial: 3, hint: 'klik WhatsApp di situs + balasan cold reach + lead konten' },
  { id: 'organic_clicks', label: 'Klik organik Google', period: 'w7', initial: 5, hint: 'Search Console, 7 hari' },
  { id: 'organic_nonbrand', label: 'Tayangan non-merek Google', period: 'w7', initial: 8, hint: 'Search Console 7 hari, tayangan di luar beranda/portfolio/kontak/tentang/jasa/meca (kueri umum, bukan pencarian nama kami)' },
]);

// ---------- periode (WIB) ----------
export const dayIdx = (ms) => Math.floor((ms + WIB) / DAY);
export const dayIso = (d) => new Date(d * DAY).toISOString().slice(0, 10);
/** Periode yang memuat waktu ms. p3 = blok 3 hari; w7 = minggu Senin..Minggu. */
export function periodOf(kind, ms) {
  const d = dayIdx(ms);
  if (kind === 'p3') { const b = Math.floor(d / 3); return { key: `p3-${b}`, startDay: b * 3, endDay: b * 3 + 2 }; }
  const start = d - ((d + 3) % 7); return { key: `w7-${start}`, startDay: start, endDay: start + 6 };
}
const stepOf = (kind) => (kind === 'p3' ? 3 : 7);
export const periodLabel = (p) => `${dayIso(p.startDay)} s/d ${dayIso(p.endDay)}`;

// ---------- nilai KPI per periode (murni) ----------
/** data = { events:[{at,source}], gsc:[{at,clicks7,impressions7}] }. Mengembalikan { value|null, bySource? }. */
export function valueFor(kpi, p, data) {
  const inP = (at) => { const t = Date.parse(at); if (!Number.isFinite(t)) return false; const d = dayIdx(t); return d >= p.startDay && d <= p.endDay; };
  if (kpi.id === 'leads') {
    const bySource = {}; let n = 0;
    for (const e of data.events ?? []) if (inP(e.at)) { n++; bySource[e.source] = (bySource[e.source] ?? 0) + 1; }
    return { value: n, bySource };
  }
  const snaps = (data.gsc ?? []).filter((g) => inP(g.at)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const last = snaps[snaps.length - 1]; const v = kpi.id === 'organic_clicks' ? last?.clicks7 : last?.nonBrand7;
  return { value: Number.isFinite(v) ? v : null };
}

export const raiseTarget = (t, factor = CONFIG.raiseFactor) => Math.max(t + 1, Math.ceil(t * factor));

export function freshState(nowMs) {
  return { startedAt: new Date(nowMs).toISOString(), startMs: nowMs, targets: Object.fromEntries(KPIS.map((k) => [k.id, { target: k.initial, level: 1, streak: 0 }])), closed: {}, raises: [] };
}

/** Murni: proses semua periode TERTUTUP yang belum dinilai, naikkan target bila perlu. Mengembalikan state baru (tidak mengubah masukan). */
export function advance(state0, data, nowMs, cfg = CONFIG) {
  const state = JSON.parse(JSON.stringify(state0)); const today = dayIdx(nowMs);
  for (const k of KPIS) {
    const t = state.targets[k.id] ?? (state.targets[k.id] = { target: k.initial, level: 1, streak: 0 }); const closed = (state.closed[k.id] ??= {});
    let p = periodOf(k.period, state.startMs);
    while (p.endDay < today) {
      if (!closed[p.key]) {
        const { value } = valueFor(k, p, data);
        if (value == null) closed[p.key] = { period: periodLabel(p), value: null, target: t.target, hit: null }; // tak terbaca: tidak menaikkan, tidak mereset
        else {
          const hit = value >= t.target; closed[p.key] = { period: periodLabel(p), value, target: t.target, hit };
          t.streak = hit ? t.streak + 1 : 0;
          if (t.streak >= cfg.raiseAfter) { const to = raiseTarget(t.target, cfg.raiseFactor); state.raises.push({ kpi: k.id, period: periodLabel(p), from: t.target, to, at: new Date(nowMs).toISOString() }); t.target = to; t.level++; t.streak = 0; }
        }
      }
      p = periodOf(k.period, (p.startDay + stepOf(k.period)) * DAY - WIB + 1);
    }
  }
  return state;
}

/** Murni: kondisi periode berjalan + riwayat singkat untuk tiap KPI. */
export function snapshot(state, data, nowMs, cfg = CONFIG) {
  return KPIS.map((k) => {
    const t = state.targets[k.id]; const p = periodOf(k.period, nowMs); const { value, bySource } = valueFor(k, p, data);
    const elapsed = Math.min(1, (nowMs + WIB - p.startDay * DAY) / ((p.endDay - p.startDay + 1) * DAY));
    const status = value == null ? 'tak-terbaca' : value >= t.target ? 'tercapai' : value >= t.target * elapsed * 0.8 ? 'sesuai-laju' : 'tertinggal';
    const hist = Object.values(state.closed[k.id] ?? {}).slice(-6);
    return { id: k.id, label: k.label, hint: k.hint, period: k.period === 'p3' ? '3 hari' : '1 minggu', periodLabel: periodLabel(p), value, bySource: bySource ?? null, target: t.target, level: t.level, streak: t.streak, raiseAfter: cfg.raiseAfter, nextTarget: raiseTarget(t.target, cfg.raiseFactor), pct: value == null ? null : Math.round((value / t.target) * 100), status, history: hist };
  });
}

// ---------- I/O ----------
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const isoOr = (v) => (v && Number.isFinite(Date.parse(v)) ? v : null);

/** Murni: kode ref "(Ref: K7F3A)" dari teks pesan WhatsApp masuk. Hanya pesan yang benar-benar terkirim membawa kode ini. */
export function extractRefs(text) { return [...String(text ?? '').matchAll(/\bRef:?\s*([A-HJ-NP-Z2-9]{5})\b/gi)].map((m) => m[1].toUpperCase()); }

async function fetchWaClicks(env, refsSeen = []) {
  const cache = path.join(DIR, 'wa-clicks.json');
  try {
    const require = createRequire('D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json'); const { createClient } = require('@supabase/supabase-js');
    const s = createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await s.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD }); if (login.error) throw new Error(login.error.message);
    // Konfirmasi: kode ref yang muncul di pesan WhatsApp masuk menandai klik itu sebagai lead aktual.
    for (const x of refsSeen) await s.from('wa_clicks').update({ confirmed_at: x.at }).eq('ref', x.ref).is('confirmed_at', null);
    const since = new Date(Date.now() - 45 * DAY).toISOString();
    const r = await s.from('wa_clicks').select('at,page,source,content_code,ref,confirmed_at').gte('at', since).order('at', { ascending: false }).limit(5000); if (r.error) throw new Error(r.error.message);
    fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(cache, JSON.stringify({ at: new Date().toISOString(), rows: r.data })); return { rows: r.data, live: true };
  } catch (e) { const c = rd(cache, null); return { rows: c?.rows ?? [], live: false, galat: String(e.message).slice(0, 120) }; }
}

export async function gather(root = ROOT) {
  const env = Object.fromEntries((() => { try { return fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/); } catch { return []; } })().map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  // Pesan masuk (ditulis jembatan JARVIS ke inbound.jsonl) + konfirmasi manual (kpi-confirm.jsonl) yang memuat kode ref.
  const refsSeen = []; const seen = new Set();
  for (const m of [...rl(path.join(root, 'workspace/marketing/coldreach/inbound.jsonl')), ...rl(path.join(DIR, 'kpi-confirm.jsonl'))]) for (const ref of extractRefs(m.text ?? m.ref)) if (!seen.has(ref)) { seen.add(ref); refsSeen.push({ ref, at: isoOr(m.at) ?? new Date().toISOString() }); }
  const wa = await fetchWaClicks(env, refsSeen); const events = []; wa.clicks = wa.rows.length; wa.confirmed = 0;
  for (const r of wa.rows) if (isoOr(r.confirmed_at)) { wa.confirmed++; events.push({ at: r.confirmed_at, source: 'situs-wa' }); } // hanya klik yang terbukti jadi pesan
  for (const e of rl(path.join(root, 'workspace/marketing/coldreach/ledger.jsonl'))) if ((e.type === 'reply' || e.type === 'hot') && isoOr(e.at)) events.push({ at: e.at, source: 'cold-wa' });
  for (const q of rl(path.join(root, 'workspace/marketing/email/queue.jsonl'))) if (q.replied && isoOr(q.repliedAt ?? q.sentAt)) events.push({ at: q.repliedAt ?? q.sentAt, source: 'cold-email' });
  for (const l of rl(path.join(root, 'workspace/agent/megaclass/leads.jsonl'))) if (isoOr(l.at)) events.push({ at: l.at, source: 'konten' });
  const gsc = rl(path.join(root, 'workspace/marketing/seo/gsc-history.jsonl')).filter((g) => isoOr(g.at));
  return { events, gsc, wa };
}

export async function tick(nowMs = Date.now()) {
  fs.mkdirSync(DIR, { recursive: true });
  const data = await gather(); const stateFile = path.join(DIR, 'kpi-state.json');
  const state = advance(rd(stateFile, null) ?? freshState(nowMs), data, nowMs);
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 1));
  const kpis = snapshot(state, data, nowMs);
  const sources = {}; for (const e of data.events) if (dayIdx(Date.parse(e.at)) >= dayIdx(nowMs) - 6) sources[e.source] = (sources[e.source] ?? 0) + 1;
  const waTop = {}; for (const r of data.wa.rows) { const k = r.source || 'langsung'; waTop[k] = (waTop[k] ?? 0) + 1; }
  const latest = { at: new Date(nowMs).toISOString(), asOfDay: dayIso(dayIdx(nowMs)), kpis, raises: state.raises.slice(-10), sources7d: sources, waFunnel45d: { klik: data.wa.clicks ?? 0, pesanTerkonfirmasi: data.wa.confirmed ?? 0 }, waClicksBySource45d: waTop, waClicksLive: data.wa.live, waClicksError: data.wa.galat ?? null, definisiLead: 'klik tombol WhatsApp di situs + balasan cold reach (WhatsApp/email) + lead konten yang dicatat owner' };
  fs.writeFileSync(path.join(DIR, 'kpi-latest.json'), JSON.stringify(latest, null, 1));
  return latest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2];
  if (cmd === 'tick') console.log(JSON.stringify(await tick(), null, 1));
  else if (cmd === 'confirm') { // owner/agen: kpi.mjs confirm K7F3A  (bukti pesan masuk di WhatsApp, bila pembaca otomatis belum ada)
    const refs = extractRefs(`Ref ${process.argv[3] ?? ''}`); if (!refs.length) console.log('kode ref 5 karakter diperlukan'); else { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(path.join(DIR, 'kpi-confirm.jsonl'), JSON.stringify({ at: new Date().toISOString(), ref: `Ref ${refs[0]}` }) + '\n'); console.log('dicatat', refs[0]); }
  } else if (cmd === 'status') console.log(JSON.stringify(rd(path.join(DIR, 'kpi-latest.json'), { galat: 'belum ada; jalankan tick' }), null, 1));
  else console.log('perintah: tick | status');
}
