#!/usr/bin/env node
// publish.mjs — Admin Publikasi Mega Class: memposting HANYA konten yang di-approve owner (hash cocok), saklar live platform dinyalakan owner, tidak dijeda, jeda 2 hari.
// TIDAK PERNAH meng-approve. Memakai Chrome otomatis profil megaclass (login sekali). Hasil tidak pasti tidak pernah diulang otomatis.
//   node scripts/megaclass/publish.mjs --plan                  tampilkan keputusan dan penahan (tanpa browser)
//   node scripts/megaclass/publish.mjs --once | --watch        posting bila semua pagar lolos
//   node scripts/megaclass/publish.mjs --dry MC-001 --platform tiktok   persiapan lengkap, berhenti sebelum Post, unggahan dibuang
//   node scripts/megaclass/publish.mjs --live tiktok on|off | --pause | --resume    pengaturan owner
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEGACLASS_DIR } from './leads.mjs';
import { readPlan, setPlanStatus } from './plan-store.mjs';
import { loadConfig } from './checks.mjs';
import { canPublish, latestDecision, recoverStale } from './publish-core.mjs';
import { buildPackage, readDecisions, readLedger, writeLedger, readSettings, writeSettings, publishView } from './owner-gate.mjs';
import { recordPosted } from './metrics.mjs';
import { openSocialChrome, sessionState } from '../autopost/social-login.mjs';
import { acquireBrowser, releaseBrowser, browserHolder } from '../autopost/browser-lock.mjs';
import { postInstagram, StepError } from '../autopost/instagram.mjs';
import { postTikTok, dryRunTikTok } from '../autopost/tiktok.mjs';
import { dryRunInstagram } from '../autopost/instagram.mjs';
import { postTikTokVideo, dryRunTikTokVideo } from './tiktok-video.mjs';
import { postThreads, dryRunThreads } from '../autopost/threads.mjs';
import { writeHeartbeat, acquireLock, releaseLock } from '../heartbeat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const log = (m) => { if (!process.env.VITEST) console.log(`${new Date().toISOString()} ${m}`); };
const BRAND = 'megaclass';

/** Keputusan untuk papan: apa yang berikutnya dan apa penahannya (sumber tunggal: owner-gate.publishView). */
export function planPublication({ now = Date.now() } = {}) {
  const v = publishView({ now });
  const items = readPlan();
  return { job: v.next ? { ...v.next, item: items.find((i) => i.id === v.next.id) } : null, blocked: v.blocked, settings: v.settings };
}

const flowFor = (item, platform, dry) => {
  if (platform === 'threads') return dry ? dryRunThreads : postThreads; // teks + gambar atau video MP4
  if (item.format === 'video-faceless' && platform === 'tiktok') return dry ? dryRunTikTokVideo : postTikTokVideo;
  if (platform === 'instagram') return dry ? dryRunInstagram : postInstagram; // slide, atau MP4 sebagai Reels (instagram.mjs memilih lewat pkg.video)
  return dry ? dryRunTikTok : postTikTok;
};

export async function publishJob({ id, platform, dry = false }) {
  const items = readPlan(); const config = loadConfig(); const item = items.find((i) => i.id === id);
  if (!item) throw new Error(`konten ${id} tidak ada`);
  if (!item.platforms.includes(platform)) throw new Error(`${id} tidak direncanakan untuk ${platform}`);
  const pkg = buildPackage(id, { plan: items, config });
  if (!pkg.ok) throw new Error(`paket tidak layak: ${pkg.errors.join('; ')}`);
  if (!dry) { // pagar terakhir tepat sebelum browser dibuka (keadaan bisa berubah sejak perencanaan)
    const g = canPublish({ settings: readSettings(), platform, content: id, hash: pkg.hash, decision: latestDecision(readDecisions(), id), ledger: readLedger(), nowMs: Date.now() });
    if (!g.ok) return { status: 'ditahan', reasons: g.reasons };
  }
  if (!acquireBrowser('megaclass-publish')) return { status: 'ditahan', reasons: [`Chrome sosial dipakai ${browserHolder()}`] };
  const evidenceDir = path.join(MEGACLASS_DIR, 'evidence', id, `${platform}-${Date.now()}${dry ? '-dry' : ''}`);
  let s = null; const ledger = readLedger(); const at = new Date().toISOString();
  const entry = { content: id, platform, at, mode: dry ? 'dry' : 'live', status: 'sedang_diposting', evidenceDir: path.relative(ROOT, evidenceDir) };
  try {
    s = await openSocialChrome(platform, { headless: false, offscreen: true, brand: BRAND });
    const st = sessionState(platform, await s.ctx.cookies());
    if (!st.loggedIn) throw new StepError('sesi', `sesi ${platform} tidak masuk (${st.reason}); jalankan social-login.mjs --brand megaclass --platform ${platform}`);
    const flow = flowFor(item, platform, dry);
    // Render video juga menyimpan frame slide-*.png; tanpa penyaringan ini Instagram memposting video sebagai carousel (MC-010).
    const adapted = { slides: item.format === 'video-faceless' ? [] : pkg.slides, video: pkg.video, caption: pkg.caption, captionFull: platform === 'threads' && pkg.captionThreads ? pkg.captionThreads : pkg.captionFull, hashtags: pkg.hashtags };
    if (dry) { const r = await flow({ page: s.page, pkg: adapted, evidenceDir, log }); writeLedger([...ledger, { ...entry, status: 'dry_ok' }]); return { status: 'dry_ok', ...r }; }
    writeLedger([...ledger]); // (entri live ditulis tepat sebelum klik final)
    const r = await flow({ page: s.page, pkg: adapted, evidenceDir, log, onBeforeShare: async () => { writeLedger([...readLedger(), entry]); } });
    const cur = readLedger(); const idx = cur.findIndex((e) => e.content === id && e.platform === platform && e.at === at);
    const final = { ...entry, status: r.status, reason: r.reason, ...(r.note ? { note: r.note } : {}) }; if (idx >= 0) cur[idx] = final; else cur.push(final); writeLedger(cur);
    if (r.status === 'diposting') { recordPosted({ content: id, platform, at, status: 'diposting', caption: pkg.captionFull }); setPlanStatus(id, 'tayang'); }
    return r;
  } catch (e) {
    // Galat SEBELUM klik final: belum terkirim; tercatat sebagai gagal (batas percobaan dijaga pemanggil).
    const msg = String(e.message ?? e).slice(0, 300);
    if (!dry) { const cur = readLedger().filter((x) => !(x.content === id && x.platform === platform && x.at === at && x.status === 'sedang_diposting')); writeLedger([...cur, { ...entry, status: 'gagal', error: msg }]); }
    return { status: 'gagal', error: msg };
  } finally { try { await s?.close(); } catch { /* sudah tertutup */ } releaseBrowser('megaclass-publish'); }
}

export async function once() {
  const rec = recoverStale(readLedger(), Date.now());
  if (rec.recovered) { writeLedger(rec.ledger); log(`pemulihan: ${rec.recovered} posting menggantung ditandai tidak_pasti (periksa akun)`); }
  const { job, blocked } = planPublication();
  if (!job) return { status: 'tidak-ada', blocked };
  log(`posting ${job.id} → ${job.platform}`);
  return { job, ...(await publishJob({ id: job.id, platform: job.platform })) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const g = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  if (a.includes('--plan')) { const r = planPublication(); console.log(JSON.stringify({ berikutnya: r.job ? { id: r.job.id, platform: r.job.platform } : null, ditahan: r.blocked, pengaturan: r.settings }, null, 2)); process.exit(0); }
  if (a.includes('--pause') || a.includes('--resume')) { const s = readSettings(); s.paused = a.includes('--pause'); writeSettings(s); console.log(s.paused ? 'penerbitan dijeda' : 'penerbitan dilanjutkan (pastikan saklar live platform sesuai keinginan)'); process.exit(0); }
  if (a.includes('--live')) { const p = g('--live'); const v = a[a.indexOf('--live') + 2]; if (!['instagram', 'tiktok', 'threads'].includes(p) || !['on', 'off'].includes(v)) { console.error('Pakai: --live instagram|tiktok|threads on|off'); process.exit(1); } const s = readSettings(); s.platforms[p].live = v === 'on'; writeSettings(s); console.log(`saklar live ${p}: ${v}`); process.exit(0); }
  if (a.includes('--dry')) { const r = await publishJob({ id: g('--dry'), platform: g('--platform', 'tiktok'), dry: true }); console.log(JSON.stringify(r, null, 2)); process.exit(r.status === 'dry_ok' ? 0 : 1); }
  const watch = a.includes('--watch'); const ms = Number(g('--interval', 120)) * 1000;
  const lock = acquireLock(ROOT, 'megaclass-publisher'); if (!lock.ok) { console.error(`publisher Mega Class sudah berjalan (pid ${lock.pid})`); process.exit(1); }
  let running = false; // satu posting bisa lebih lama dari interval: siklus tumpang tindih dulu menimpa catatan ledger
  const tick = async () => { if (running) { writeHeartbeat(ROOT, 'megaclass-publisher', { ok: true, busy: 'posting', busyUntil: Date.now() + 8 * 60_000, intervalMs: ms }); return; } running = true; try { const r = await once(); if (r.status !== 'tidak-ada') log(`hasil: ${r.status}${r.reasons ? ' — ' + r.reasons.join('; ') : ''}${r.error ? ' — ' + r.error : ''}`); const failed = r.status === 'gagal'; writeHeartbeat(ROOT, 'megaclass-publisher', { ok: !failed, ...(failed ? { error: r.error ?? 'Posting gagal' } : {}), lastStatus: r.status, intervalMs: ms }); } catch (e) { log('galat: ' + String(e.message ?? e).slice(0, 300)); writeHeartbeat(ROOT, 'megaclass-publisher', { ok: false, error: String(e.message ?? e).slice(0, 160), intervalMs: ms }); } finally { running = false; } };
  if (!watch) { await tick(); releaseLock(lock.file); process.exit(0); }
  await tick(); setInterval(tick, ms); process.on('SIGINT', () => { releaseLock(lock.file); process.exit(0); });
}
