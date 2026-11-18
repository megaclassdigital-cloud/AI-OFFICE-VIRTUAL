// streak.mjs — pelacak KONSISTENSI posting Mega Class 30 hari (KODE, dari ledger; bukan perkiraan).
// Mulai 18 Nov 2026, berakhir 17 Des 2026. Menghitung hari-slot kalender yang terpenuhi, kelengkapan tiga platform per konten, dan stok konten siap tayang.
// Peringatan dini: stok < 2 konten, slot terlewat tanpa posting, konten menunggu persetujuan owner menumpuk.
import fs from 'node:fs';
import path from 'node:path';

export const CAMPAIGN = Object.freeze({ start: '2026-11-18', days: 30 });
const OFF = 420; const ALL = ['instagram', 'tiktok', 'threads'];
const ROOT = path.resolve(import.meta.dirname, '../..');
const wibDay = (ms) => new Date(ms + OFF * 60000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();

/** Murni. Masukan: ledger [{content,platform,at,mode,status}], plan items [{id,status}], decisions, settings.calendar, nowMs. */
export function summarize({ ledger = [], plan = [], decisions = [], calendar = [], nowMs = Date.now(), campaign = CAMPAIGN }) {
  const today = wibDay(nowMs); const end = addDays(campaign.start, campaign.days - 1);
  const posts = ledger.filter((e) => e.mode === 'live' && e.status === 'diposting' && wibDay(Date.parse(e.at)) >= campaign.start);
  const byDay = {}; for (const p of posts) { const d = wibDay(Date.parse(p.at)); (byDay[d] ??= new Set()).add(p.platform); }
  const slotDays = []; for (let d = campaign.start; d <= (today < end ? today : end); d = addDays(d, 1)) if (calendar.some((c) => Number(c.day) === dow(d))) slotDays.push(d);
  const missed = slotDays.filter((d) => d < today && !byDay[d]);
  const full = {}; for (const p of posts) (full[p.content] ??= new Set()).add(p.platform);
  const doneAll = Object.entries(full).filter(([, s]) => ALL.every((x) => s.has(x))).map(([c]) => c);
  const decided = (id) => [...decisions].reverse().find((d) => d.id === id);
  const live = plan.filter((i) => ['disetujui', 'menunggu', 'tayang'].includes(i.status ?? ''));
  const stock = live.filter((i) => decided(i.id)?.decision === 'approve' && !doneAll.includes(i.id)).map((i) => i.id);
  const awaiting = plan.filter((i) => i.status === 'menunggu' && decided(i.id)?.decision !== 'approve').map((i) => i.id);
  const warnings = [];
  if (stock.length < 2) warnings.push(`stok siap tayang tinggal ${stock.length} konten (target minimal 2)`);
  if (missed.length) warnings.push(`slot terlewat tanpa posting: ${missed.join(', ')}`);
  if (awaiting.length >= 3) warnings.push(`${awaiting.length} konten menunggu persetujuan owner: ${awaiting.join(', ')}`);
  const dayNo = Math.max(1, Math.min(campaign.days, Math.round((Date.parse(today) - Date.parse(campaign.start)) / 86400000) + 1));
  return { today, dayNo, end, postsTotal: posts.length, daysWithPost: Object.keys(byDay).length, slotDaysSoFar: slotDays.length, missed, contentsAllPlatforms: doneAll, stock, awaiting, warnings,
    perPlatform: Object.fromEntries(ALL.map((p) => [p, posts.filter((x) => x.platform === p).length])) };
}

export function render(s) {
  const L = [`# Konsistensi posting 30 hari (hari ke-${s.dayNo}/30, sampai ${s.end})`, `Dibuat otomatis dari ledger; ${s.today} WIB.`, '',
    `- Posting live sejak mulai: **${s.postsTotal}** (Instagram ${s.perPlatform.instagram}, TikTok ${s.perPlatform.tiktok}, Threads ${s.perPlatform.threads})`,
    `- Hari dengan posting: ${s.daysWithPost}; hari-slot kalender sejauh ini: ${s.slotDaysSoFar}; terlewat: ${s.missed.length ? s.missed.join(', ') : 'tidak ada'}`,
    `- Konten tayang di ketiga platform: ${s.contentsAllPlatforms.length ? s.contentsAllPlatforms.join(', ') : 'belum ada'}`,
    `- Stok siap tayang (disetujui, belum lengkap di tiga platform): ${s.stock.length ? s.stock.join(', ') : 'kosong'}`,
    `- Menunggu persetujuan owner: ${s.awaiting.length ? s.awaiting.join(', ') : 'tidak ada'}`, ''];
  L.push(s.warnings.length ? '## Peringatan\n' + s.warnings.map((w) => `- ${w}`).join('\n') : '## Peringatan\nTidak ada.');
  return L.join('\n') + '\n';
}

const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
export function writeStreak(nowMs = Date.now()) {
  const M = path.join(ROOT, 'workspace/agent/megaclass'); const led = rj(path.join(M, 'mega-ledger.json'), []); const plan = rj(path.join(M, 'plan.json'), { items: [] });
  let decisions = []; try { decisions = fs.readFileSync(path.join(M, 'decisions.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { /* belum ada */ }
  const settings = rj(path.join(M, 'publish-settings.json'), {});
  const s = summarize({ ledger: Array.isArray(led) ? led : led.entries ?? [], plan: plan.items ?? [], decisions, calendar: settings.calendar ?? [], nowMs });
  const out = path.join(ROOT, 'reports/kpi/konsistensi-30hari.md'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, render(s)); return { out, s };
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) { const r = writeStreak(); console.log(fs.readFileSync(r.out, 'utf8')); }
