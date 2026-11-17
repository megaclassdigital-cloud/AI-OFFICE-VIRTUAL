// owner-gate.mjs — gerbang keputusan OWNER untuk konten Mega Class: paket (caption + media + hash), keputusan append-only, pengaturan penerbitan.
// Dipanggil HANYA oleh Office View (setelah PIN owner diverifikasi) dan CLI owner. Tidak ada tool plugin/agent yang mengimpor modul ini.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { MEGACLASS_DIR } from './leads.mjs';
import { readPlan, setPlanStatus } from './plan-store.mjs';
import { loadConfig } from './checks.mjs';
import { composeCaption, mergeSettings, packageHash, pngSize, validatePackage, latestDecision, nextPublication, weekCalendar } from './publish-core.mjs';
import { readJsonSafe, writeJsonAtomic } from '../safe-json.mjs';

export const DECISIONS_FILE = path.join(MEGACLASS_DIR, 'decisions.jsonl');
export const SETTINGS_FILE = path.join(MEGACLASS_DIR, 'publish-settings.json');
export const LEDGER_FILE = path.join(MEGACLASS_DIR, 'mega-ledger.json');
export const runDirOf = (id) => path.join(MEGACLASS_DIR, 'runs', id);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

export function readDecisions(file = DECISIONS_FILE) {
  if (!existsSync(file)) return [];
  const out = []; for (const l of readFileSync(file, 'utf8').split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* lewati */ } }
  return out;
}
export const readSettings = () => mergeSettings(readJsonSafe(SETTINGS_FILE, {}) ?? {});
export const writeSettings = (s) => { mkdirSync(MEGACLASS_DIR, { recursive: true }); writeJsonAtomic(SETTINGS_FILE, s); };
export const readLedger = () => readJsonSafe(LEDGER_FILE, []) ?? [];
export const writeLedger = (l) => { mkdirSync(MEGACLASS_DIR, { recursive: true }); writeJsonAtomic(LEDGER_FILE, l.slice(-500)); };

/** Bangun paket posting sebuah konten dari folder run (hasil render + brief). Mengembalikan { ok, errors, ... , hash }. */
export function buildPackage(id, { plan = readPlan(), config = loadConfig() } = {}) {
  const item = plan.find((p) => p.id === id); if (!item) return { ok: false, errors: [`butir rencana ${id} tidak ada`], id };
  const dir = runDirOf(id); const renderDir = path.join(dir, 'render');
  const brief = readJson(path.join(dir, 'brief.json')); const rr = readJson(path.join(renderDir, 'render-result.json'));
  if (!brief || !rr?.ok) return { ok: false, errors: ['brief atau hasil render belum ada/gagal'], id, item };
  const files = existsSync(renderDir) ? readdirSync(renderDir).filter((f) => /^slide-[0-9]+\.png$/.test(f)).sort() : [];
  const slides = files.map((name) => ({ name, path: path.join(renderDir, name), size: pngSize(readFileSync(path.join(renderDir, name))) }));
  const vf = rr.video?.file ? path.join(renderDir, rr.video.file) : null;
  const video = vf && existsSync(vf) ? { file: rr.video.file, path: vf, bytes: statSync(vf).size, seconds: rr.video.seconds, audio: rr.video.audio, narrated: rr.video.narrated, meanDb: rr.video.meanDb } : null;
  const cap = composeCaption({ brief, plan: item, config });
  const errors = validatePackage({ plan: item, media: { slides, video }, captionFull: cap.captionFull, captionThreads: cap.captionThreads, config });
  const hash = packageHash({ captionFull: cap.captionFull, captionThreads: cap.captionThreads, fingerprint: rr.fingerprint, format: item.format, platforms: item.platforms });
  return { ok: errors.length === 0, errors, id, item, brief, slides, video, ...cap, title: undefined, hash, fingerprint: rr.fingerprint, renderDir, warnings: rr.warnings ?? [] };
}

/**
 * Catat keputusan owner. decision: approve | reject | revise. approve hanya untuk konten berstatus 'menunggu' dengan paket valid; hash paket dicatat.
 * revise: to = designer|scriptwriter + note (orkestrator membuat ulang tahap itu dengan catatan owner). Mengembalikan { ok, error?, record? }.
 */
export function recordDecision({ id, decision, note = '', platforms = null, to = null, now = new Date() }, { plan = readPlan(), config = loadConfig(), file = DECISIONS_FILE, planFile = undefined } = {}) {
  const item = plan.find((p) => p.id === id); if (!item) return { ok: false, error: `konten ${id} tidak ada` };
  if (!['approve', 'reject', 'revise'].includes(decision)) return { ok: false, error: 'keputusan harus approve|reject|revise' };
  if (!['menunggu', 'disetujui'].includes(item.status ?? 'rencana') && decision !== 'reject') return { ok: false, error: `konten ${id} berstatus "${item.status ?? 'rencana'}"; hanya yang menunggu keputusan owner (lolos QA) yang bisa diputuskan` };
  const rec = { id, decision, note: String(note).slice(0, 800), at: now.toISOString() };
  if (decision === 'approve') {
    const pkg = buildPackage(id, { plan, config });
    if (!pkg.ok) return { ok: false, error: `paket belum layak: ${pkg.errors.join('; ')}` };
    const allowed = platforms?.length ? platforms.filter((p) => item.platforms.includes(p)) : item.platforms;
    if (!allowed.length) return { ok: false, error: 'platform tidak sesuai rencana' };
    rec.hash = pkg.hash; rec.platforms = allowed;
  }
  if (decision === 'revise') { rec.to = to === 'scriptwriter' ? 'scriptwriter' : 'designer'; if (!rec.note.trim()) return { ok: false, error: 'revisi wajib disertai catatan' }; }
  mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(rec) + '\n', 'utf8');
  if (decision === 'approve') setPlanStatus(id, 'disetujui', { file: planFile });
  if (decision === 'reject') setPlanStatus(id, 'ditolak', { file: planFile });
  return { ok: true, record: rec };
}

/** Ringkasan untuk TV: konten menunggu owner (dengan paket ringkas) dan status keputusan tiap konten. */
export function ownerQueue({ plan = readPlan(), decisions = readDecisions(), config = loadConfig() } = {}) {
  return plan.filter((p) => ['menunggu', 'disetujui', 'ditolak'].includes(p.status ?? 'rencana')).map((p) => {
    const d = latestDecision(decisions, p.id); const pkg = buildPackage(p.id, { plan, config });
    return { id: p.id, status: p.status, funnel: p.funnel, format: p.format, platforms: p.platforms, cta: p.cta, ok: pkg.ok, errors: pkg.errors, warnings: pkg.warnings, caption: pkg.captionFull, slides: pkg.slides?.map((s) => s.name) ?? [], video: pkg.video ? { file: pkg.video.file, seconds: pkg.video.seconds } : null, hash: pkg.hash, decision: d ? { decision: d.decision, at: d.at, note: d.note, current: d.decision !== 'approve' || d.hash === pkg.hash } : null };
  });
}

/** Keadaan penerbitan: pengaturan, yang berikutnya, penahan per konten, dan riwayat ledger. Murni dari berkas. */
export function publishView({ now = Date.now(), plan = readPlan(), config = loadConfig() } = {}) {
  const decisions = readDecisions(); const ledger = readLedger(); const settings = readSettings();
  const hashes = {}; for (const it of plan) if (['menunggu', 'disetujui', 'tayang'].includes(it.status ?? 'rencana')) hashes[it.id] = buildPackage(it.id, { plan, config }).hash;
  const r = nextPublication({ items: plan, decisions, hashes, ledger, settings, nowMs: now });
  return { settings, next: r.job ? { id: r.job.id, platform: r.job.platform } : null, blocked: r.blocked, ledger: ledger.slice(-8).reverse(), calendar: weekCalendar({ items: plan, ledger, settings, nowMs: now }) };
}
