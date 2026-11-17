// metrics.mjs — metrik performa konten Mega Class (KODE MURNI + JSONL). Angka hanya dari pembacaan nyata (kolektor) atau input owner; tidak pernah ditebak.
// Baris append-only di workspace/agent/megaclass/metrics.jsonl; yang berlaku per (konten, platform) = pembacaan TERBARU.
// diagnose() membandingkan performa terbaru dengan sebelumnya per platform dan per funnel; Manager membaca hasilnya, bukan menebak.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MEGACLASS_DIR } from './leads.mjs';
import { scoreContent } from './plan-core.mjs';
import { matchContent } from '../engagement/comments-core.mjs';

export const METRICS_FILE = path.join(MEGACLASS_DIR, 'metrics.jsonl');
export const POSTED_FILE = path.join(MEGACLASS_DIR, 'posted.jsonl');
const COUNT_KEYS = ['views', 'likes', 'comments', 'shares', 'saves'];
const isCount = (v) => v === null || (Number.isInteger(v) && v >= 0);

const readJsonl = (file) => {
  if (!existsSync(file)) return [];
  const out = []; for (const line of readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch { /* baris rusak: lewati */ } }
  return out;
};

/** Validasi baris metrik. Angka tak terbaca = null (bukan 0). */
export function validateMetricRow(r) {
  const errors = [];
  if (!/^MC-[0-9]{3,4}$/.test(r?.content ?? '')) errors.push('content harus MC-n');
  if (!['instagram', 'tiktok', 'threads'].includes(r?.platform)) errors.push('platform tidak dikenal');
  if (!['collector', 'owner'].includes(r?.source)) errors.push('source harus collector|owner');
  if (!r?.capturedAt || Number.isNaN(Date.parse(r.capturedAt))) errors.push('capturedAt tidak valid');
  for (const k of COUNT_KEYS) if (!isCount(r?.metrics?.[k] ?? null)) errors.push(`metrics.${k} harus bilangan bulat ≥ 0 atau null`);
  return errors;
}

export function recordMetrics(row, { file = METRICS_FILE, now = new Date() } = {}) {
  const rec = { capturedAt: now.toISOString(), ...row, metrics: Object.fromEntries(COUNT_KEYS.map((k) => [k, row.metrics?.[k] ?? null])) };
  const errors = validateMetricRow(rec); if (errors.length) throw new Error('metrik tidak valid: ' + errors.join('; '));
  mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(rec) + '\n', 'utf8');
  return rec;
}
export const readMetrics = (file = METRICS_FILE) => readJsonl(file);

/** Pembacaan terbaru per (konten, platform). Pembacaan owner menang atas kolektor bila lebih baru atau sama. */
export function latestMetrics(rows) {
  const best = new Map();
  for (const r of rows) { const k = `${r.content}|${r.platform}`; const c = best.get(k); if (!c || r.capturedAt >= c.capturedAt) best.set(k, r); }
  return [...best.values()];
}

/** Gabung metrik semua platform sebuah konten (jumlah). null jika tidak ada satu pun pembacaan. */
export function combinedMetrics(rows, content) {
  const mine = latestMetrics(rows).filter((r) => r.content === content); if (!mine.length) return null;
  const sum = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])); for (const r of mine) for (const k of COUNT_KEYS) sum[k] += r.metrics[k] ?? 0;
  return { ...sum, platforms: mine.map((r) => r.platform) };
}

/** Catatan posting (ledger ringkas) untuk memetakan caption TikTok/IG ke kode MC-n. */
export function recordPosted(entry, { file = POSTED_FILE } = {}) {
  mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8'); return entry;
}
export const readPosted = (file = POSTED_FILE) => readJsonl(file);
export const contentIndex = (posted = readPosted()) => posted.filter((p) => p.status === 'diposting' && p.caption).sort((a, b) => String(b.at).localeCompare(String(a.at))).map((p) => ({ content: p.content, caption: p.caption }));

/** Posting TikTok Studio (parseTikTokContent) → baris metrik untuk konten kita; yang tidak cocok dilewati (dilaporkan). */
export function tiktokToRows(posts, index, now = new Date()) {
  const rows = []; const unmatched = [];
  for (const p of posts) {
    const content = matchContent(p.title, index);
    if (!content) { unmatched.push(p.title.slice(0, 50)); continue; }
    rows.push({ content, platform: 'tiktok', source: 'collector', capturedAt: now.toISOString(), metrics: { views: p.views, likes: p.likes, comments: p.comments, shares: null, saves: null } });
  }
  return { rows, unmatched };
}

/**
 * Diagnosis performa. items: butir rencana; rows: metrik terbaru; leads: ringkasan lead (byContent).
 * Keluar: per platform (rata-rata skor 3 terbaru vs 3 sebelumnya, arah), per funnel, dan catatan bahasa Indonesia. < 5 konten ber-data = "belum cukup data".
 */
export function diagnose(items, rows, leadsByContent = {}) {
  const latest = latestMetrics(rows); const byId = new Map(items.map((i) => [i.id, i]));
  const scored = latest.map((r) => ({ r, item: byId.get(r.content), s: scoreContent(r.metrics, leadsByContent[r.content] ?? 0) })).filter((x) => x.item).sort((a, b) => String(a.r.capturedAt).localeCompare(String(b.r.capturedAt)));
  const contents = new Set(scored.map((x) => x.r.content));
  const out = { enoughData: contents.size >= 5, contents: contents.size, platforms: {}, funnels: {}, notes: [] };
  if (!out.enoughData) { out.notes.push(`belum cukup data (${contents.size} konten ber-metrik; butuh 5)`); }
  const avg = (xs, f) => (xs.length ? xs.reduce((a, x) => a + f(x), 0) / xs.length : 0);
  for (const platform of ['instagram', 'tiktok', 'threads']) {
    const xs = scored.filter((x) => x.r.platform === platform);
    if (xs.length < 2) { out.platforms[platform] = { n: xs.length, trend: 'belum-cukup-data' }; continue; }
    const cut = Math.max(1, Math.floor(xs.length / 2)); const prev = xs.slice(0, xs.length - cut).slice(-3); const cur = xs.slice(-cut).slice(-3);
    const a = avg(prev, (x) => x.s.engagement); const b = avg(cur, (x) => x.s.engagement); const va = avg(prev, (x) => x.s.views); const vb = avg(cur, (x) => x.s.views);
    const change = a > 0 ? (b - a) / a : 0; const vchange = va > 0 ? (vb - va) / va : 0;
    const trend = change <= -0.2 || vchange <= -0.3 ? 'turun' : change >= 0.2 || vchange >= 0.3 ? 'naik' : 'datar';
    out.platforms[platform] = { n: xs.length, trend, engagementChange: Number(change.toFixed(2)), viewsChange: Number(vchange.toFixed(2)), recentIds: cur.map((x) => x.r.content) };
    if (out.enoughData && trend !== 'naik') out.notes.push(`${platform}: ${trend} (keterlibatan ${(change * 100).toFixed(0)}%, views ${(vchange * 100).toFixed(0)}%) pada ${cur.map((x) => x.r.content).join(', ')} dibanding sebelumnya; periksa funnel/segmen/sudut konten itu.`);
  }
  for (const f of ['tofu', 'mofu', 'bofu']) {
    const xs = scored.filter((x) => x.item.funnel === f);
    out.funnels[f] = { n: xs.length, avgViews: Math.round(avg(xs, (x) => x.s.views)), avgEngagement: Number(avg(xs, (x) => x.s.engagement).toFixed(3)), leads: xs.reduce((a, x) => a + x.s.leads, 0) };
  }
  if (out.enoughData && out.funnels.bofu.n >= 2 && out.funnels.bofu.leads === 0) out.notes.push('BOFU belum menghasilkan lead sama sekali: cek CTA, bukti, dan apakah audiensnya segmen yang tepat.');
  return out;
}

/** "1.2K" "3,4 rb" "1.234" "2M" → bilangan bulat, atau null bila bukan angka. */
export function parseCountText(s) {
  const m = /^\s*([0-9][0-9.,]*)\s*(k|rb|ribu|m|jt|juta)?\s*$/i.exec(String(s ?? '')); if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase(); let num = m[1];
  if (unit) num = num.replace(',', '.'); else num = num.replace(/[.,](?=\d{3}(\D|$))/g, '');
  const v = Number(num); if (!Number.isFinite(v)) return null;
  return Math.round(v * ({ k: 1e3, rb: 1e3, ribu: 1e3, m: 1e6, jt: 1e6, juta: 1e6 }[unit] ?? 1));
}

/** Teks halaman post Instagram → { caption, likes, comments, views } (null bila tidak terbaca; tidak ditebak). */
export function parseIgMetrics(text, parsedComments = null) {
  const t = String(text ?? '');
  let likes = null; const lm = /(?:^|\n)\s*([0-9][0-9.,]*\s*(?:[kKmM]|rb|jt)?)\s+likes?\b/i.exec(t); if (lm) likes = parseCountText(lm[1]);
  if (likes === null) { const o = /liked by\s+.+?\s+and\s+([0-9][0-9.,]*)\s+others/i.exec(t); if (o) likes = (parseCountText(o[1]) ?? 0) + 1; }
  let views = null; const vm = /(?:^|\n)\s*([0-9][0-9.,]*\s*(?:[kKmM]|rb|jt)?)\s+(?:views|plays)\b/i.exec(t); if (vm) views = parseCountText(vm[1]);
  const comments = parsedComments === null ? null : parsedComments;
  return { likes, comments, views };
}
