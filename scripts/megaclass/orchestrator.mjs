#!/usr/bin/env node
// orchestrator.mjs (Mega Class) — I/O untuk jalur produksi Mega Class Digital (company "Mega Class Digital", prefix MEG).
// Keputusan ada di pipeline-core.mjs (murni). Skrip ini hanya: membaca rencana tervalidasi, membuat issue tahap untuk agent,
// memeriksa keluaran dengan KODE (checks.mjs), merender (render.mjs), dan menyimpan keadaan. Tidak pernah memposting dan tidak memutuskan approval.
//   node scripts/megaclass/orchestrator.mjs --once | --watch [--interval 20] | --status | --dry-run
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, copyFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEGACLASS_DIR, readLeads } from './leads.mjs';
import { readMetrics } from './metrics.mjs';
import { readDecisions } from './owner-gate.mjs';
import { latestDecision } from './publish-core.mjs';
import { readOwnerNotes, notesContext } from './owner-notes.mjs';
import { appendOutbox } from '../manager-outbox.mjs';
import { ownerBacksound, OWNER_UPLOAD_DIR } from './audio-mix.mjs';
import { checkUrl } from '../../plugins/aao-approval-gate/src/url-check.js';
import { verifyPage } from './source-verify.mjs';
import { validateResearch, researchReady, bindSumberToPool, renderPool, researchDescription, decideResearch } from './research-core.mjs';
import { fetchSeed, renderSeed } from './rss-seed.mjs';
import { needsPlanning, decidePlanning, mergeDraft, nextIds, renderManagerContext, planningDescription } from './planning.mjs';
import { readPlan, savePlan, setPlanStatus } from './plan-store.mjs';
import { DEFAULT_RULES, repairPlanItems, dedupeSumber, ensureBofu, sourceKeys, dedupeAngle } from './plan-core.mjs';
import { validate } from '../../schemas/validate.mjs';
import { checkStoryboard } from './storyboard-checks.mjs';
import { draftStoryboard } from './storyboard-draft.mjs';
import { STAGES, STAGE_AGENT, STAGE_OUTPUT, newJob, step, pickNext, stageDescription, LIMITS } from './pipeline-core.mjs';
import { checkBrief, normalizeFacelessBrief, checkDesign, checkMegaQa, BRAND_DIR, loadConfig, loadTemplates } from './checks.mjs';
import { writeJsonAtomic, readJsonSafe } from '../safe-json.mjs';
import { statfsSync } from 'node:fs';
import { logFailure } from './failure-log.mjs';
import { decideStart, mergeSettings, DEFAULTS as AUTO_DEFAULTS } from './autonomy-core.mjs';
import { loadCapacity } from '../capacity.mjs';
import { checkTurn, markWaiting, noteStart as noteTurnStart } from '../turn.mjs';
import { writeHeartbeat, waitForPaperclip, isConnectionError, acquireLock, releaseLock } from '../heartbeat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RUNS = path.join(MEGACLASS_DIR, 'runs');
export const USED_SOURCES_FILE = path.join(MEGACLASS_DIR, 'used-sources.json');
export const USED_ANGLES_FILE = path.join(MEGACLASS_DIR, 'used-angles.json');
export const STATE_FILE = path.join(MEGACLASS_DIR, 'pipeline-state.json');
const LOG = path.join(ROOT, 'reports', 'megaclass-orchestrator.log');
export const runDir = (id) => path.join(RUNS, id);

const a = process.argv.slice(2);
const arg = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d);
const API = arg('--api', process.env.AAO_PAPERCLIP_API ?? 'http://127.0.0.1:3177/api');
const DRY = a.includes('--dry-run');
const log = (m) => { const l = `${new Date().toISOString()} ${m}`; if (!process.env.VITEST) console.log(l); if (!process.env.VITEST) try { mkdirSync(path.dirname(LOG), { recursive: true }); writeFileSync(LOG, l + '\n', { flag: 'a' }); } catch { /* disk penuh: lanjut */ } };
const j = async (p, o) => { const r = await fetch(API + p, o); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
const jb = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body), 'utf8') });

// ── Keadaan job (berkas tunggal, atomik) ──
export const readState = (file = STATE_FILE) => readJsonSafe(file, { jobs: [] });
export const writeState = (s, file = STATE_FILE) => { mkdirSync(path.dirname(file), { recursive: true }); writeJsonAtomic(file, s); };

export function filesFor(id) {
  const d = runDir(id);
  return { dir: d, brief: path.join(d, 'brief.json'), design: path.join(d, 'design.json'), storyboard: path.join(d, 'storyboard.json'), draft: path.join(d, 'storyboard-draft.json'), checker: path.join(ROOT, 'scripts', 'megaclass', 'check-output.mjs'), qa: path.join(d, 'qa-result.json'), renderDir: path.join(d, 'render'), checks: path.join(d, 'checks.json'), templates: path.join(BRAND_DIR, 'templates.json'), skill: path.join(BRAND_DIR, '..', 'skills', 'storytelling-short', 'SKILL.md'), skill2: path.join(BRAND_DIR, '..', 'skills', 'video-quality', 'SKILL.md'), skill3: path.join(BRAND_DIR, '..', 'skills', 'voice-narration', 'SKILL.md'), skill4: path.join(BRAND_DIR, '..', 'skills', 'trend-sound', 'SKILL.md'), skillTalent: path.join(BRAND_DIR, '..', 'skills', 'talent-studio', 'SKILL.md') };
}
const outFile = (id, stage) => path.join(runDir(id), STAGE_OUTPUT[stage].file);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** Periksa keluaran tahap dengan KODE. Mengembalikan { ok, errors, warnings, qaReturn, fatal } atau null bila berkas belum ada. */
export function checkOutput(id, stage, planItem) {
  const r = checkOutputRaw(id, stage, planItem);
  if (r && r.ok === false && r.errors?.length) { // setiap penolakan kode dicatat agar agen belajar dari kegagalan (failure-log.mjs)
    let stamp = 0; try { stamp = statSync(outFile(id, stage)).mtimeMs; } catch { /* berkas hilang */ }
    logFailure({ dir: MEGACLASS_DIR, reportFile: path.join(ROOT, 'reports', 'megaclass', 'KEGAGALAN-AGEN.md'), id, stage, agent: STAGE_AGENT[stage] ?? stage, errors: r.errors, fileStamp: stamp });
  }
  return r;
}
function checkOutputRaw(id, stage, planItem) {
  const f = outFile(id, stage); if (!existsSync(f)) return null;
  const data = readJson(f); if (!data) return { ok: false, errors: [`${STAGE_OUTPUT[stage].file} bukan JSON yang valid`] };
  if (stage === 'scriptwriter') {
    const n = normalizeFacelessBrief(data, planItem); // batas format (narasi 80, broll.after 1..8) dibereskan KODE, bukan memaksa LLM mengulang 3x
    if (n.changes.length) { try { writeFileSync(f, JSON.stringify(n.brief, null, 2)); } catch { /* tetap periksa versi dinormalisasi */ } const r0 = checkBrief(n.brief, planItem); return { ...r0, warnings: [...(r0.warnings ?? []), ...n.changes.map((c) => 'dinormalisasi kode: ' + c)] }; }
    return checkBrief(data, planItem);
  }
  if (stage === 'video-editor') { const brief = readJson(outFile(id, 'scriptwriter')); if (!brief) return { ok: false, errors: ['brief.json hilang'] }; return checkStoryboard(data, brief, planItem); }
  if (stage === 'designer') { const brief = readJson(outFile(id, 'scriptwriter')); if (!brief) return { ok: false, errors: ['brief.json hilang'] }; return checkDesign(data, brief, planItem); }
  const r = checkMegaQa(data);
  // QA tidak boleh meloloskan paket yang gagal cek kode (render gagal sudah ditangani sebelum QA).
  if (r.ok) { const rr = readJson(path.join(filesFor(id).renderDir, 'render-result.json')); if (!rr?.ok) return { ok: false, errors: ['hasil render tidak ada atau gagal; QA tidak boleh meloloskan'] }; }
  return r;
}

// ── Paperclip ──
let ctx = null;
async function context() {
  if (ctx) return ctx;
  const companies = await j('/companies'); const company = companies.find((c) => /^mega class digital$/i.test(c.name));
  if (!company) throw new Error('company "Mega Class Digital" tidak ditemukan di Paperclip (jalankan install-division --division megaclassdigital)');
  const agents = await j(`/companies/${company.id}/agents`); const project = (await j(`/companies/${company.id}/projects`))[0];
  ctx = { company, agents, project };
  return ctx;
}
const comment = async (issueId, text) => j(`/issues/${issueId}/comments`, jb('POST', { body: `[Orkestrator] ${text}` }));

async function ensureActive(ag) { const cur = await j('/agents/' + ag.id).catch(() => null); if (cur && ['error', 'paused'].includes(cur.status)) { await j('/agents/' + ag.id + '/resume', jb('POST', {})); log(`agent ${ag.name} dibangunkan (status ${cur.status})`); } }

async function createStage(job, stage, feedback, plan) {
  const { company, agents, project } = await context();
  const ag = agents.find((x) => x.name === STAGE_AGENT[stage]); if (!ag) throw new Error(`agent ${STAGE_AGENT[stage]} tidak ada`);
  await ensureActive(ag);
  const item = plan.find((p) => p.id === job.id);
  const f = filesFor(job.id); mkdirSync(f.dir, { recursive: true });
  // Skrip Scriptwriter diterjemahkan kode ke draf storyboard valid; Video Editor mengeksekusinya jadi video (bukan menebak format). Tanpa draf yang valid, tahap berjalan seperti biasa.
  if (stage === 'video-editor') {
    try {
      const brief = readJson(outFile(job.id, 'scriptwriter')); const sc = loadTemplates().scenes;
      if (brief?.video?.mode === 'talent-studio' || brief?.video?.scenes?.every((x) => x.adegan)) { const d = draftStoryboard(brief, { secondsPerScene: sc.secondsPerScene, totalSeconds: sc.totalSeconds }); if (!d.errors.length) writeFileSync(f.draft, JSON.stringify(d.storyboard, null, 2) + '\n'); else { delete f.draft; log(`${job.id}: draf storyboard tidak dibuat (${d.errors[0]})`); } } else delete f.draft;
    } catch (e) { delete f.draft; log(`${job.id}: draf storyboard gagal: ${String(e?.message ?? e).slice(0, 120)}`); }
  } else delete f.draft;
  if (stage === 'video-editor' && f.draft && draftFallbackOk() && draftEligibleFeedback(feedback)) {
    try {
      copyFileSync(f.draft, f.storyboard); const chk = checkOutput(job.id, 'video-editor', item);
      if (chk?.ok) { log(`${job.id}: Video Editor dilewati (mode limit): draf mekanis kode dipakai, lolos pemeriksaan`); return DRAFT_USED; }
      unlinkSync(f.storyboard); log(`${job.id}: draf mekanis tidak lolos (${(chk?.errors ?? []).join('; ').slice(0, 140)}); tahap Video Editor tetap dibuat`);
    } catch (e) { log(`${job.id}: draf mekanis gagal dipakai: ${String(e?.message ?? e).slice(0, 100)}`); }
  }
  // Path dalam teks issue memakai garis miring biasa: "\runs" terbaca "\r" (carriage return) sehingga agen Claude menulis ke folder yang salah (MC-003, 11 Nov 2026). Node dan Windows menerima "/".
  const slash = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/\\/g, '/') : v]));
  const description = stageDescription({ stage, item, files: slash({ ...f, output: outFile(job.id, stage), videoNote: 'video.webm' }), feedback });
  const made = await j(`/companies/${company.id}/issues`, jb('POST', { title: `${job.id} · ${STAGE_AGENT[stage]} (${new Date().toISOString().slice(11, 19)})`, description, status: 'todo', projectId: project.id, assigneeAgentId: ag.id }));
  let id = made?.id;
  if (!id) {
    const all = await j(`/companies/${company.id}/issues`).catch(() => []);
    id = (Array.isArray(all) ? all : all?.issues ?? []).filter((x) => String(x.title ?? '').startsWith(`${job.id} · ${STAGE_AGENT[stage]} (`) && !['cancelled', 'done'].includes(x.status)).sort((p, q) => Date.parse(q.createdAt ?? 0) - Date.parse(p.createdAt ?? 0))[0]?.id;
  }
  if (!id) throw new Error(`issue tahap ${stage} untuk ${job.id} tidak terbaca setelah dibuat`);
  log(`${job.id}: tahap ${STAGE_AGENT[stage]} dibuat`);
  return id;
}

/** Keputusan owner memengaruhi job: approve → approved, reject → done; revise (lebih baru dari penantian) dikembalikan sebagai fakta. */
function syncOwner(job) {
  const d = latestDecision(readDecisions(), job.id); if (!d) return null;
  if (d.decision === 'approve') { job.phase = 'approved'; return null; }
  if (d.decision === 'reject') { job.phase = 'done'; return null; }
  if (d.decision === 'revise' && Date.parse(d.at) > (job.awaitedMs ?? 0)) return d;
  return null;
}

async function gatherFacts(job, planItem, nowMs) {
  const facts = { nowMs, stage: null, output: null, render: null, format: planItem?.format, capacity: CAP, draftFallback: draftFallbackOk() };
  if (job.phase === 'awaiting_owner') { const d = syncOwner(job); if (d) facts.ownerRevision = { to: d.to, note: d.note }; return facts; }
  if (job.phase === 'rendering') { facts.render = await gateRenderAudio(job, planItem, await doRender(job, planItem)); return facts; }
  if (job.phase !== 'running' || !job.stageIssueId) return facts;
  const stage = STAGES[job.stageIndex];
  const issue = await j(`/issues/${job.stageIssueId}`);
  const { company } = await context();
  const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=60`).catch(() => []);
  const mine = (Array.isArray(runs) ? runs : []).filter((r) => r.agentId === issue.assigneeAgentId && Date.parse(r.startedAt ?? r.createdAt ?? 0) >= (job.stageStartedMs ?? 0) - 5000);
  const active = mine.some((r) => ['running', 'queued'].includes(r.status));
  const last = mine.find((r) => !['cancelled', 'scheduled_retry'].includes(r.status));
  // Run dibatalkan dari luar (restart/operator) membuat isu `blocked` tanpa run aktif dan tanpa keluaran: dulu menunggu batas waktu tahap. Kini dianggap gagal agar dicoba ulang (14 Nov 2026).
  const orphaned = !active && !last && mine.some((r) => r.status === 'cancelled') && issue.status === 'blocked' && !(existsSync(outFile(job.id, STAGES[job.stageIndex])) && statSync(outFile(job.id, STAGES[job.stageIndex])).mtimeMs >= (job.stageStartedMs ?? 0) - 5000);
  const failed = orphaned || (!active && !!last && ['failed', 'error', 'timed_out'].includes(last.status) && !['in_review', 'done'].includes(issue.status));
  facts.stage = { status: issue.status, failed, error: failed ? (orphaned ? 'run dibatalkan dari luar sebelum menulis keluaran' : last.error) : undefined };
  // Keluaran segar (ditulis sejak tahap mulai) dinilai bila issue sudah in_review/done/blocked ATAU file stabil >= 45 dtk (agent lupa complete_stage).
  const f = outFile(job.id, stage);
  if (existsSync(f)) {
    const st = statSync(f); const fresh = st.mtimeMs >= (job.stageStartedMs ?? 0) - 5000;
    if (fresh && (['in_review', 'done', 'blocked'].includes(issue.status) || nowMs - st.mtimeMs >= 45_000)) {
      facts.output = checkOutput(job.id, stage, planItem);
      if (stage === 'scriptwriter' && facts.output?.ok && planItem?.format === 'video-faceless') { const brief0 = readJson(f); const bad = await verifyTrenSource(brief0); await pruneSoundTren(f, brief0); try { askOwnerBacksound(job.id); } catch { /* permintaan ke owner opsional */ } const all = [bad].filter(Boolean); if (all.length) facts.output = { ...facts.output, ok: false, errors: [...(facts.output.errors ?? []), ...all] }; }
      if (facts.output && !['in_review', 'done', 'blocked'].includes(issue.status)) { facts.stage.status = 'in_review'; for (const r of mine.filter((x) => ['running', 'queued'].includes(x.status))) await j(`/heartbeat-runs/${r.id}/cancel`, jb('POST', {})).catch(() => {}); await j(`/issues/${job.stageIssueId}`, jb('PATCH', { status: 'in_review' })).catch(() => {}); }
    }
  }
  return facts;
}

/** R-TREN (kode): sumber tren harus halaman nyata yang bisa dibuka. Menolak 404/galat dan pengalihan ke beranda (URL karangan yang "dipulihkan" situs ke root). Mengembalikan teks galat atau null. */
export async function verifyTrenSource(brief, check = checkUrl) {
  const u = brief?.tren?.sumber; if (!u) return null;
  const e = await verifyPageUrl(u, check); return e ? 'tren.sumber ' + e : null;
}

/** URL harus terbuka (bukan 404/galat) dan tidak dialihkan ke beranda. Mengembalikan teks galat atau null. */
export async function verifyPageUrl(u, check = checkUrl, mustContain = null) {
  if (!u) return 'kosong';
  const r = await check(u, mustContain ? { keepBody: true } : {}).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  // 401/403/429/999 = server NYATA yang menolak bot (Forbes, LinkedIn): bukan URL karangan (itu 404/beranda). Hanya diterima bila isi tidak perlu diperiksa; cek isi sound (mustContain) tetap butuh halaman terbuka.
  if (!mustContain && r.httpStatus && [401, 403, 429, 999].includes(r.httpStatus)) return null;
  if (!r.ok || (r.httpStatus && r.httpStatus >= 400)) return `tidak bisa dibuka (${r.httpStatus ?? r.error ?? 'galat'}): ${u}. Cari halaman tren yang NYATA lewat web dan buka dulu; jangan menebak URL.`;
  try { const o = new URL(u); const f = new URL(r.finalUrl ?? u); const trim = (p) => (p.endsWith('/') ? p.slice(0, -1) : p); const host = (h) => (h.startsWith('www.') ? h.slice(4) : h); if (trim(o.pathname) !== '' && trim(f.pathname) === '' && host(f.hostname) === host(o.hostname)) return `dialihkan ke beranda (URL karangan): ${u}. Pakai halaman artikel/tren yang benar-benar ada.`; } catch { /* url sudah divalidasi skema */ }
  if (mustContain) { const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); const want = norm(mustContain); if (want.length >= 3 && !norm(r.html).includes(want)) return `halaman terbuka tetapi tidak memuat "${mustContain}" (URL karangan atau bukan halaman yang menyebut sound itu): ${u}. Pakai artikel/halaman yang benar-benar menyebut sound tersebut.`; }
  return null;
}

/** R-SOUND-TREN (kode): setiap sumber rekomendasi sound harus halaman nyata (bukan 404 / bukan dialihkan ke beranda). Mengembalikan daftar galat atau null. */
export async function verifySoundSources(sb, check = checkUrl) {
  const out = [];
  for (const [i, r] of (sb?.sound?.recommendations ?? []).entries()) {
    const e = await verifyPageUrl(r?.source, check, r?.title); if (e) out.push(`sound.recommendations[${i}].source: ${e}`);
  }
  return out.length ? out : null;
}

/** R-SOUND-TREN (kode): tiap brief.soundTren[].sumber harus halaman nyata yang MEMUAT judul sound-nya (bukan 404, bukan beranda, bukan cangkang SPA). Galat atau null. */
export async function verifySoundTren(brief, check = checkUrl) {
  const out = [];
  for (const [i, r] of (brief?.soundTren ?? []).entries()) { const e = await verifyPageUrl(r?.sumber, check, r?.title); if (e) out.push(`soundTren[${i}].sumber: ${e}`); }
  return out.length ? out : null;
}

/** soundTren = SARAN (owner 21 Nov 2026). Butir yang sumbernya tidak terverifikasi, kadaluwarsa, atau URL-nya rusak DIBUANG dari brief; brief tidak pernah ditolak karenanya. Mengembalikan jumlah yang dibuang. */
export async function pruneSoundTren(file, brief, check = checkUrl, nowMs = Date.now()) {
  const list = Array.isArray(brief?.soundTren) ? brief.soundTren : null; if (!list) return 0;
  const keep = [];
  for (const r of list) {
    let okUrl = false; try { const u = new URL(r?.sumber); okUrl = u.protocol === 'https:' && u.hostname.includes('.') && !/(^|\.)(example\.(com|org|net)|localhost)$/i.test(u.hostname); } catch { /* rusak */ }
    const d = (nowMs - Date.parse(String(r?.tanggal) + 'T00:00:00Z')) / 86400000;
    if (!okUrl || !r?.title || !Number.isFinite(d) || d > 14 || d < -1) continue;
    if (await verifyPageUrl(r.sumber, check, r.title)) continue;
    keep.push(r);
  }
  const dropped = list.length - keep.length; if (!dropped) return 0;
  const next = { ...brief }; if (keep.length) next.soundTren = keep; else delete next.soundTren;
  writeFileSync(file, JSON.stringify(next, null, 2)); brief.soundTren = keep.length ? keep : undefined; return dropped;
}

/** Pengajuan tambahan ke owner (21 Nov 2026): satu pesan per video di chat Manager yang mengajak owner mengunggah backsound sendiri (dipasang kode 15%, turun saat narasi). Sekali per id; tanpa berkas, video tetap jalan dengan narasi + efek. */
export function askOwnerBacksound(id, { chatDir = path.join(MEGACLASS_DIR, '..', 'chat'), markFile = path.join(MEGACLASS_DIR, 'owner-backsound-asked.json'), has = ownerBacksound } = {}) {
  if (!id || has(id)) return false;
  const asked = readJson(markFile) ?? {}; if (asked[id]) return false;
  asked[id] = new Date().toISOString(); mkdirSync(path.dirname(markFile), { recursive: true }); writeFileSync(markFile, JSON.stringify(asked, null, 2));
  appendOutbox(chatDir, { text: `Video ${id}: suara narasi dan efek sudah dipasang kode. Mau menambah backsound sendiri? Taruh satu file audio atau video (mp3, wav, m4a, mp4, mov) di ${OWNER_UPLOAD_DIR} dengan nama ${id}.mp3 (khusus video ini) atau umum.mp3 (semua video). Kode memasangnya pelan, 15% volume, dan otomatis turun saat narasi bicara. Tidak ada file = video jalan tanpa backsound tren, tidak ada yang tertahan.`, kind: 'permintaan-owner' });
  return true;
}

/** Gerbang audio (kode): video Mega yang audionya hilang/senyap/tanpa narasi TIDAK boleh lanjut ke QA atau owner; kembali sebagai render gagal (terlihat, bukan lolos diam-diam). */
async function gateRenderAudio(job, planItem, r) {
  if (!r?.ok || planItem?.format !== 'video-faceless') return r;
  const { judgeAudio } = await import('./video-verify.mjs'); const rr = readJson(path.join(filesFor(job.id).renderDir, 'render-result.json'));
  const errs = judgeAudio(rr?.video);
  // Sertakan SEBAB dari peringatan render (mis. narasi melebihi durasi adegan, MP4 ditolak) agar Video Editor memperbaiki akar masalahnya, bukan menebak.
  const causes = (r.warnings ?? []).filter((w) => /MP4 ditolak|MP4 HyperFrames (gagal|galat)|melebihi adegan|narasi gagal|NARASI TIDAK/i.test(w));
  return errs.length ? { ...r, ok: false, errors: [...(r.errors ?? []), ...errs.map((e) => 'AUDIO: ' + e), ...causes.map((c) => 'SEBAB: ' + c)] } : r;
}

async function doRender(job, planItem) {
  const f = filesFor(job.id);
  if (planItem?.format === 'video-faceless' && planItem.talent) return renderTalentJob(job, planItem, f);
  if (planItem?.format === 'video-faceless') {
    const { renderStoryboard } = await import('./video-scenes.mjs'); const storyboard = readJson(f.storyboard); const brief = readJson(f.brief);
    if (!storyboard || !brief) return { ok: false, errors: ['storyboard.json atau brief.json tidak terbaca'] };
    try { const r = await renderStoryboard({ storyboard, brief, plan: planItem, outDir: f.renderDir, log });
      // Mesin MP4 opsional (MEGA_VIDEO_ENGINE=hyperframes): storyboard yang sama dirender HyperFrames dan frame hasilnya diperiksa. Gagal = peringatan; WebM lama tetap sah.
      if (r.ok && (process.env.MEGA_VIDEO_ENGINE ?? 'hyperframes') === 'hyperframes') {
        try {
          const { composeAndRender } = await import('./hf-compose.mjs'); const m = await composeAndRender({ storyboard, brief, plan: planItem, name: job.id, quality: process.env.MEGA_VIDEO_QUALITY || 'standard', log });
          if (m.ok && m.mp4) {
            const dest = path.join(f.renderDir, `${job.id}-9x16.mp4`); copyFileSync(m.mp4, dest); r.warnings = [...(r.warnings ?? []), `MP4 HyperFrames ${m.durationSec} dtk, ${m.seconds} dtk render`, ...(m.warnings ?? []).filter((w) => /audio|suara|efek|narasi|backsound/i.test(w))];
            // Yang dinilai dan diposting harus berkas MP4 hasil render (diperiksa ffprobe), bukan WebM bisu dari mesin lama.
            const { probeVideo, judgeVideo } = await import('./video-verify.mjs');
            const jv = judgeVideo(probeVideo(dest), { expectedSec: m.plannedSec ?? storyboard.scenes.reduce((a, s) => a + s.seconds, 0) }); // acuan = durasi setelah menyesuaikan narasi (sebelumnya MP4 bersuara valid ditolak lalu WebM bisu dipakai: MC-003/MC-007)
            r.warnings.push(...jv.warnings);
            if (jv.errors.length) r.warnings.push(`MP4 ditolak pemeriksa video: ${jv.errors.join('; ')} (WebM tetap dipakai)`);
            else { const rrf = path.join(f.renderDir, 'render-result.json'); const rr = readJson(rrf); if (rr) { rr.video = { file: path.basename(dest), mime: 'video/mp4', seconds: Math.round(jv.durationSec), bytes: statSync(dest).size, audio: jv.hasAudio, narrated: m.narrated ?? null, meanDb: m.meanDb ?? null, engine: 'hyperframes' }; writeFileSync(rrf, JSON.stringify(rr, null, 2) + String.fromCharCode(10)); } }
          }
          else r.warnings = [...(r.warnings ?? []), `MP4 HyperFrames gagal: ${(m.errors ?? []).join('; ').slice(0, 200)} (WebM tetap dipakai)`];
        } catch (e) { r.warnings = [...(r.warnings ?? []), `MP4 HyperFrames galat: ${String(e.message ?? e).slice(0, 160)} (WebM tetap dipakai)`]; }
      }
      writeFileSync(f.checks, JSON.stringify({ ok: r.ok, errors: r.errors, warnings: r.warnings, fingerprint: r.fingerprint }, null, 2) + String.fromCharCode(10)); return { ok: r.ok, errors: r.errors, warnings: r.warnings }; }
    catch (e) { return { ok: false, errors: [`render galat: ${String(e.message ?? e).slice(0, 300)}`] }; }
  }
  const { renderDesign } = await import('./render.mjs'); const design = readJson(f.design); const brief = readJson(f.brief);
  if (!design || !brief) return { ok: false, errors: ['design.json atau brief.json tidak terbaca'] };
  try { const r = await renderDesign({ design, brief, plan: planItem, outDir: f.renderDir, log }); writeFileSync(f.checks, JSON.stringify({ ok: r.ok, errors: r.errors, warnings: r.warnings, fingerprint: r.fingerprint }, null, 2) + '\n'); return { ok: r.ok, errors: r.errors, warnings: r.warnings }; }
  catch (e) { return { ok: false, errors: [`render galat: ${String(e.message ?? e).slice(0, 300)}`] }; }
}

/** Arsipkan keluaran tahap yang diulang (dipindah ke arsip/, tidak dihapus) supaya yang dinilai selalu hasil baru. */
function archiveOutputs(id, stages, tag) {
  const d = path.join(runDir(id), 'arsip', tag + '-' + Date.now()); let made = false;
  for (const s of stages) { const f = outFile(id, s); if (!existsSync(f)) continue; if (!made) { mkdirSync(d, { recursive: true }); made = true; } copyFileSync(f, path.join(d, path.basename(f))); unlinkSync(f); }
}

async function applyActions(job, actions, plan) {
  for (const act of actions) {
    if (DRY) { log(`[dry-run] ${job.id} ${JSON.stringify(act).slice(0, 200)}`); continue; }
    if (act.type === 'createStage' || act.type === 'retryStage') {
      const stage = act.stage;
      const idx = STAGES.indexOf(stage);
      // Selalu arsipkan keluaran lama tahap ini dan sesudahnya (juga pada tahap pertama): berkas basi dari sesi sebelumnya membuat agen mengira pekerjaan sudah selesai (MC-003, 11 Nov 2026).
      archiveOutputs(job.id, STAGES.slice(idx), act.type === 'retryStage' ? 'ulang' : act.feedback ? 'putaran' : 'baru');
      if (act.type === 'retryStage' && act.transient) await new Promise((r) => setTimeout(r, 5000));
      if (act.type === 'retryStage') {
        const { agents } = await context(); const ag = agents.find((x) => x.name === STAGE_AGENT[stage]);
        const cur = await j('/agents/' + ag.id); if (['error', 'paused'].includes(cur.status)) await j('/agents/' + ag.id + '/resume', jb('POST', {}));
        log(`${job.id}: ulang ${STAGE_AGENT[stage]} (${act.reason})`);
      }
      job.stageIssueId = await createStage(job, stage, act.feedback ?? null, plan);
      job.stageStartedMs = Date.now();
      if (job.stageIssueId === DRAFT_USED) { job.stageIssueId = null; job.phase = 'rendering'; job.invalid = 0; job.pendingRetry = null; job.holdUntilMs = null; }
      try { setPlanStatus(job.id, 'produksi'); } catch (e) { log(`peringatan: status rencana ${job.id} belum tersimpan (${String(e.message ?? e).slice(0, 80)}); dicoba lagi tick berikutnya`); } // jangan sampai membatalkan tick setelah tahap dibuat
    } else if (act.type === 'render') log(`${job.id}: render`);
    else if (act.type === 'comment' && job.stageIssueId) await comment(job.stageIssueId, act.text).catch(() => {});
    else if (act.type === 'awaitOwner') { job.awaitedMs = Date.now(); setPlanStatus(job.id, 'menunggu'); log(`${job.id}: lolos QA, menunggu keputusan owner${act.remaining?.length ? ` (catatan tersisa: ${act.remaining.join('; ').slice(0, 160)})` : ''}`); }
    else if (act.type === 'block') log(`${job.id}: DIBLOKIR: ${act.reason}`);
  }
}

export const DRAFT_FILE = path.join(MEGACLASS_DIR, 'plan-draft.json');
export const NOTES_FILE = path.join(MEGACLASS_DIR, 'manager-notes.jsonl');
export const RESEARCH_DRAFT = path.join(MEGACLASS_DIR, 'research-draft.json');
export const POOL_FILE = path.join(MEGACLASS_DIR, 'research-pool.json');
const hasResearcher = async () => { try { return (await context()).agents.some((a) => a.name === 'Researcher'); } catch { return false; } };

async function createResearchIssue(feedback) {
  const { company, agents, project } = await context();
  const ag = agents.find((x) => x.name === 'Researcher'); if (!ag) throw new Error('agent Researcher tidak ada');
  await ensureActive(ag);
  const seed = renderSeed(await fetchSeed().catch(() => []));
  const description = researchDescription({ files: { draft: RESEARCH_DRAFT }, feedback, seed, topics: loadConfig().researchTopics ?? [] });
  const made = await j(`/companies/${company.id}/issues`, jb('POST', { title: `Riset berita segar (${new Date().toISOString().slice(11, 19)})`, description, status: 'todo', projectId: project.id, assigneeAgentId: ag.id }));
  let id = made?.id;
  if (!id) { const all = await j(`/companies/${company.id}/issues`).catch(() => []); id = (Array.isArray(all) ? all : all?.issues ?? []).filter((x) => String(x.title ?? '').startsWith('Riset berita segar (') && !['cancelled', 'done'].includes(x.status)).sort((p, q) => Date.parse(q.createdAt ?? 0) - Date.parse(p.createdAt ?? 0))[0]?.id; }
  if (!id) throw new Error('issue riset tidak terbaca setelah dibuat');
  log('riset: Researcher diminta mencari berita segar (maks 7 hari)');
  return id;
}

async function researchFacts(rs, needed, nowMs) {
  const facts = { nowMs, needed, stage: null, draft: null };
  if (rs.phase !== 'running' || !rs.issueId) return facts;
  const issue = await j(`/issues/${rs.issueId}`); const { company } = await context();
  const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=60`).catch(() => []);
  const mine = (Array.isArray(runs) ? runs : []).filter((r) => r.agentId === issue.assigneeAgentId && Date.parse(r.startedAt ?? r.createdAt ?? 0) >= (rs.startedMs ?? 0) - 5000);
  const active = mine.some((r) => ['running', 'queued'].includes(r.status)); const last = mine.find((r) => !['cancelled', 'scheduled_retry'].includes(r.status));
  const failed = !active && !!last && ['failed', 'error', 'timed_out'].includes(last.status) && !['in_review', 'done'].includes(issue.status);
  facts.stage = { status: issue.status, failed, error: failed ? last.error : undefined };
  if (existsSync(RESEARCH_DRAFT)) {
    const st = statSync(RESEARCH_DRAFT);
    if (st.mtimeMs >= (rs.startedMs ?? 0) - 5000 && (['in_review', 'done', 'blocked'].includes(issue.status) || nowMs - st.mtimeMs >= 45_000)) {
      const raw = readJson(RESEARCH_DRAFT); const list = Array.isArray(raw) ? raw : raw?.candidates;
      let r; const dead = [];
      if (!Array.isArray(list)) r = { ok: false, errors: ['research-draft.json bukan JSON yang valid / tanpa "candidates"'], candidates: [] };
      else {
        let use = list;
        if (!DRY && process.env.MEGA_SKIP_URL_CHECK !== '1') { // URL harus benar-benar terbuka (kode, bukan LLM)
          use = [];
          for (const c of list) {
            if (!/^https?:\/\//i.test(String(c?.url ?? ''))) { use.push(c); continue; } // dinilai validateResearch
            const u = await checkUrl(c.url, { keepBody: true }).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
            if (!u.ok) { dead.push(`URL tidak terbuka (${c.url}): ${u.error ?? u.httpStatus ?? 'gagal'}`); continue; }
            const v = verifyPage(c, u.html ?? '', nowMs);
            if (!v.ok) dead.push(`${String(c.judul ?? c.url).slice(0, 60)}: ${v.errors.join('; ')}`);
            else use.push({ ...c, terbit: v.terbit, tanggalTerverifikasi: v.tanggalTerverifikasi });
          }
        }
        r = validateResearch(use, nowMs); r.errors = [...dead, ...r.errors];
      }
      facts.draft = { ok: r.ok, errors: r.errors, candidates: r.candidates, notes: raw?.notes };
      if (!['in_review', 'done', 'blocked'].includes(issue.status)) facts.stage.status = 'in_review';
    }
  }
  return facts;
}

async function researchTick(state, needed, nowMs) {
  state.research ??= { phase: 'idle', attempts: 0 };
  const facts = await researchFacts(state.research, needed, nowMs);
  const { rs, actions } = decideResearch(state.research, facts);
  Object.assign(state.research, rs);
  for (const act of actions) {
    if (DRY) { log('[dry-run] riset ' + JSON.stringify(act).slice(0, 160)); continue; }
    if (act.type === 'createResearch') { if (existsSync(RESEARCH_DRAFT)) unlinkSync(RESEARCH_DRAFT); state.research.issueId = await createResearchIssue(act.feedback ?? null); state.research.startedMs = Date.now(); }
    else if (act.type === 'saveResearch') {
      mkdirSync(MEGACLASS_DIR, { recursive: true });
      writeJsonAtomic(POOL_FILE, { generatedAt: new Date(nowMs).toISOString(), windowHours: 48, notes: String(facts.draft.notes ?? '').slice(0, 500), candidates: facts.draft.candidates });
      mkdirSync(path.join(MEGACLASS_DIR, 'arsip-draf'), { recursive: true }); copyFileSync(RESEARCH_DRAFT, path.join(MEGACLASS_DIR, 'arsip-draf', `riset-${Date.now()}.json`)); unlinkSync(RESEARCH_DRAFT);
      log(`riset diterima kode: ${facts.draft.candidates.length} kandidat berita segar`);
    } else if (act.type === 'block') log('riset DIBLOKIR: ' + act.reason);
  }
}

async function createPlanningIssue(week, feedback, plan) {
  const { company, agents, project } = await context();
  const ag = agents.find((x) => x.name === 'Manager'); if (!ag) throw new Error('agent Manager tidak ada');
  await ensureActive(ag);
  const config = loadConfig();
  const description = planningDescription({ context: [renderManagerContext({ items: plan, metricRows: readMetrics(), leads: readLeads(), config }), notesContext(readOwnerNotes()), renderPool(readJson(POOL_FILE))].filter(Boolean).join(String.fromCharCode(10, 10)), week, ids: nextIds(plan, 4), files: { draft: DRAFT_FILE, schema: path.join(ROOT, 'schemas', 'megaclass-plan.json') }, feedback, config });
  const made = await j(`/companies/${company.id}/issues`, jb('POST', { title: `Rencana konten ${week} (${new Date().toISOString().slice(11, 19)})`, description, status: 'todo', projectId: project.id, assigneeAgentId: ag.id }));
  let id = made?.id;
  if (!id) { const all = await j(`/companies/${company.id}/issues`).catch(() => []); id = (Array.isArray(all) ? all : all?.issues ?? []).filter((x) => String(x.title ?? '').startsWith(`Rencana konten ${week} (`) && !['cancelled', 'done'].includes(x.status)).sort((p, q) => Date.parse(q.createdAt ?? 0) - Date.parse(p.createdAt ?? 0))[0]?.id; }
  if (!id) throw new Error('issue perencanaan tidak terbaca setelah dibuat');
  log(`perencanaan ${week}: Manager diminta menyusun rencana`);
  return id;
}

export const FORCE_PLAN_FILE = path.join(MEGACLASS_DIR, 'force-planning');
const forcePlan = () => existsSync(FORCE_PLAN_FILE);
async function planningFacts(pl, plan, nowMs, researchOk = true) {
  const need = needsPlanning(plan, new Date(nowMs), undefined, forcePlan());
  const facts = { nowMs, needed: need.needed && researchOk, week: need.week, stage: null, draft: null };
  if (pl.phase !== 'running' || !pl.issueId) return facts;
  const issue = await j(`/issues/${pl.issueId}`); const { company } = await context();
  const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=60`).catch(() => []);
  const mine = (Array.isArray(runs) ? runs : []).filter((r) => r.agentId === issue.assigneeAgentId && Date.parse(r.startedAt ?? r.createdAt ?? 0) >= (pl.startedMs ?? 0) - 5000);
  const active = mine.some((r) => ['running', 'queued'].includes(r.status)); const last = mine.find((r) => !['cancelled', 'scheduled_retry'].includes(r.status));
  const failed = !active && !!last && ['failed', 'error', 'timed_out'].includes(last.status) && !['in_review', 'done'].includes(issue.status);
  facts.stage = { status: issue.status, failed, error: failed ? last.error : undefined };
  if (existsSync(DRAFT_FILE)) {
    const st = statSync(DRAFT_FILE);
    if (st.mtimeMs >= (pl.startedMs ?? 0) - 5000 && (['in_review', 'done', 'blocked'].includes(issue.status) || nowMs - st.mtimeMs >= 45_000)) {
      const raw = readJson(DRAFT_FILE); const pool = readJson(POOL_FILE); let draftItems = raw ? repairPlanItems(Array.isArray(raw) ? raw : raw.items) : null; let bindErr = [];
      if (Array.isArray(draftItems)) { const dd = dedupeSumber(draftItems, readJson(USED_SOURCES_FILE) ?? {}); draftItems = dd.items; { const da = dedupeAngle(draftItems, readJson(USED_ANGLES_FILE) ?? []); draftItems = da.items; if (da.dropped.length) console.log(`[plan] butir dibuang karena sudut berulang (jendela ${6} butir): ${da.dropped.join(', ')}`); } if (dd.dropped.length) console.log(`[plan] butir dibuang karena memakai ulang URL berita: ${dd.dropped.join(', ')}`); } { const eb = ensureBofu(draftItems, DEFAULT_RULES.minBofuPerWeek); draftItems = eb.items; if (eb.promoted.length) console.log(`[plan] butir dipromosikan jadi BOFU (minggu tanpa BOFU): ${eb.promoted.join(', ')}`); } 
      if (pool && Array.isArray(draftItems)) { const b = bindSumberToPool(draftItems, pool); draftItems = b.items; bindErr = b.errors; } // sumber wajib dari kolam Researcher; judul/terbit/ringkasan diisi KODE dari kolam
      const r = bindErr.length ? { ok: false, errors: bindErr, items: plan } : raw ? mergeDraft(plan, draftItems) : { ok: false, errors: ['plan-draft.json bukan JSON yang valid'] };
      if (r.ok && !pool && !DRY && process.env.MEGA_SKIP_URL_CHECK !== '1') { // URL sumber harus benar-benar terbuka (kode, bukan LLM); gagal = draf ditolak dan Manager mendapat alasannya
        const draftItems = Array.isArray(raw) ? raw : raw.items; const bad = [];
        for (const it of draftItems) for (const s of it.sumber ?? []) { const u = await checkUrl(s.url).catch((e) => ({ ok: false, error: String(e?.message ?? e) })); if (!u.ok) bad.push(`${it.id}: URL sumber tidak terbuka (${s.url}): ${u.error ?? u.httpStatus ?? 'gagal'}`); }
        if (bad.length) { r.ok = false; r.errors = bad; r.items = plan; }
      }
      facts.draft = { ok: r.ok, errors: r.errors, items: r.items, notes: raw?.notes };
      if (facts.draft && !['in_review', 'done', 'blocked'].includes(issue.status)) facts.stage.status = 'in_review';
    }
  }
  return facts;
}

async function planningTick(state, plan, nowMs) {
  state.planning ??= { phase: 'idle', attempts: 0 };
  // Riset dulu (Researcher), baru perencanaan (Manager): tanpa agen Researcher, Manager meriset sendiri seperti sebelumnya.
  let researchOk = true;
  if (await hasResearcher()) {
    researchOk = researchReady(readJson(POOL_FILE), nowMs);
    const needed = !researchOk && state.planning.phase === 'idle' && needsPlanning(plan, new Date(nowMs), undefined, forcePlan()).needed;
    await researchTick(state, needed, nowMs);
  }
  const facts = await planningFacts(state.planning, plan, nowMs, researchOk);
  const { pl, actions } = decidePlanning(state.planning, facts);
  Object.assign(state.planning, pl);
  for (const act of actions) {
    if (DRY) { log('[dry-run] perencanaan ' + JSON.stringify(act).slice(0, 160)); continue; }
    if (act.type === 'createPlanning') { if (existsSync(DRAFT_FILE)) { mkdirSync(path.join(MEGACLASS_DIR, 'arsip-draf'), { recursive: true }); copyFileSync(DRAFT_FILE, path.join(MEGACLASS_DIR, 'arsip-draf', `draf-${Date.now()}.json`)); unlinkSync(DRAFT_FILE); } state.planning.issueId = await createPlanningIssue(act.week, act.feedback ?? null, plan); state.planning.startedMs = Date.now(); }
    else if (act.type === 'savePlan') {
      const r = savePlan(facts.draft.items, { rules: { ...DEFAULT_RULES }, prevalidated: true });
      if (r.saved) { const ah = readJson(USED_ANGLES_FILE) ?? []; const have = new Set(ah.map((h) => h.id)); for (const it of facts.draft.items) if (!have.has(it.id)) ah.push({ id: it.id, angle: it.angle }); writeFileSync(USED_ANGLES_FILE, JSON.stringify(ah, null, 1)); }
      if (r.saved) { const used = readJson(USED_SOURCES_FILE) ?? {}; for (const it of facts.draft.items) for (const k of sourceKeys(it)) used[k] ??= it.id; writeFileSync(USED_SOURCES_FILE, JSON.stringify(used, null, 1)); }
      if (!r.saved) { log('rencana gagal disimpan: ' + r.errors.join('; ')); state.planning.phase = 'idle'; continue; }
      if (facts.draft.notes) { mkdirSync(MEGACLASS_DIR, { recursive: true }); writeFileSync(NOTES_FILE, JSON.stringify({ at: new Date().toISOString(), notes: String(facts.draft.notes).slice(0, 2000) }) + '\n', { flag: 'a' }); }
      mkdirSync(path.join(MEGACLASS_DIR, 'arsip-draf'), { recursive: true }); copyFileSync(DRAFT_FILE, path.join(MEGACLASS_DIR, 'arsip-draf', `diterima-${Date.now()}.json`)); unlinkSync(DRAFT_FILE);
      log(`rencana diterima kode: ${facts.draft.items.length - plan.length} butir baru`);
      try { if (forcePlan()) unlinkSync(FORCE_PLAN_FILE); } catch { /* sudah hilang */ }
    } else if (act.type === 'block') log('perencanaan DIBLOKIR: ' + act.reason);
  }
}

// ── Lapisan operasional (meniru EdukasiAI): settings.json milik owner, status.json untuk UI/TV, breaker.json, log.json ──
export const AUTO_DIR = path.join(MEGACLASS_DIR, 'autonomy');
const BOOT_MS = Date.now();
let CAP_PREV = 'normal';
const DONE_OK = new Set(['awaiting_owner', 'approved', 'published', 'done', 'rejected']);
/** Kapasitas model Mega (agen produksi video); dibaca sekali per putaran. Gagal baca = normal. */
let CAP = null;
export const CAP_NEEDED = ['Scriptwriter', 'Video Editor', 'QA'];
/**
 * Mode limit (15 Nov 2026): bila model utama Video Editor terblokir (hemat/darurat), tahap LLM itu DILEWATI dan draf mekanis KODE (storyboard-draft.json) dipakai
 * langsung bila lolos pemeriksaan resmi. Draf sudah memuat naskah, adegan, sound tren, dan jeda; Video Editor hanya memoles (waktu baca, sfx, highlight). Umpan balik
 * QA/owner/render tetap lewat LLM (ditahan bila model kuat habis). MEGA_DRAFT_FALLBACK=off mematikan.
 */
export const DRAFT_USED = 'DRAFT-FALLBACK';
export const draftFallbackOk = (cap = CAP) => process.env.MEGA_DRAFT_FALLBACK !== 'off' && !!cap && cap.level !== 'normal' && !!cap.agents?.['Video Editor'] && (cap.agents['Video Editor'].primaryBlocked || !cap.agents['Video Editor'].strongAvailable);
export const draftEligibleFeedback = (fb) => !fb || /^Keluaran ditolak kode/.test(String(fb));
function freeDiskC() { try { const s = statfsSync(process.env.LOCALAPPDATA ?? 'C:/'); return Number(s.bavail) * Number(s.bsize) / 1048576; } catch { return null; } }
export function autonomyGate(state, nowMs, { dir = AUTO_DIR, freeMemMB = os.freemem() / 1048576, freeDiskMB = freeDiskC(), bootMs = BOOT_MS, capacity = null } = {}) {
  mkdirSync(dir, { recursive: true });
  const F = { settings: path.join(dir, 'settings.json'), status: path.join(dir, 'status.json'), breaker: path.join(dir, 'breaker.json'), log: path.join(dir, 'log.json') };
  if (!existsSync(F.settings)) writeJsonAtomic(F.settings, { ...AUTO_DEFAULTS });
  const settings = mergeSettings(readJsonSafe(F.settings, {}) ?? {});
  const breaker = readJsonSafe(F.breaker, {}) ?? {}; const startLog = readJsonSafe(F.log, []) ?? [];
  const jobs = state.jobs ?? [];
  const outcomes = jobs.slice(breaker.resetAfterCount ?? 0).filter((x) => x.phase === 'blocked' || DONE_OK.has(x.phase)).map((x) => (x.phase === 'blocked' ? 'blocked' : 'ok'));
  const d = decideStart({ settings, nowMs, bootMs, freeMemMB, freeDiskMB, awaitingOwner: jobs.filter((x) => x.phase === 'awaiting_owner').length, startedToday: startLog.filter((e) => nowMs - e.atMs < 24 * 3_600_000).length, breakerUntilMs: breaker.untilMs ?? null, outcomes, capacity, turn: process.env.VITEST ? null : checkTurn('mega', { nowMs }) });
  if (d.code === 'giliran') markWaiting('mega', { nowMs });
  if (d.trip) { writeJsonAtomic(F.breaker, { untilMs: d.retryAtMs, resetAfterCount: jobs.length, reason: d.reason }); log('PEMUTUS Mega Class: ' + d.reason); }
  const prev = readJsonSafe(F.status, {}) ?? {};
  writeJsonAtomic(F.status, { at: nowMs, enabled: settings.enabled, code: d.code, reason: d.reason, retryAtMs: d.retryAtMs ?? null, awaitingOwner: jobs.filter((x) => x.phase === 'awaiting_owner').length, startedToday: startLog.filter((e) => nowMs - e.atMs < 24 * 3_600_000).length, maxPerDay: settings.maxPerDay, maxAwaitingOwner: settings.maxAwaitingOwner, freeMemMB: Math.round(freeMemMB), active: jobs.filter((x) => ['queued', 'running', 'rendering'].includes(x.phase)).map((x) => x.id) });
  if (prev.code !== d.code && !d.trip) log('Mega Class otonom: ' + d.code + ' — ' + d.reason);
  return { ...d, noteStart: (id) => { writeJsonAtomic(F.log, [...startLog, { atMs: nowMs, id }].slice(-100)); noteTurnStart('mega', { nowMs }); }, startLog };
}

export async function once() {
  const state = readState(); let plan = readPlan(); const nowMs = Date.now();
  CAP = process.env.VITEST || DRY ? null : loadCapacity('megaclassdigital', { nowMs, needed: CAP_NEEDED });
  if (CAP && CAP.level !== 'normal' && CAP.level !== CAP_PREV) log('Kapasitas model: ' + CAP.level + ' — ' + CAP.reason);
  CAP_PREV = CAP?.level ?? 'normal';
  await planningTick(state, plan, nowMs); plan = readPlan();
  // Mulai konten baru bila slot kosong.
  // MEGA_MAX_ACTIVE: turunkan paralelisme di mesin dengan RAM ketat (agen opencode ~400 MB per proses; kosong = bawaan LIMITS.maxActive).
  const gate = process.env.VITEST || DRY ? { allow: true, limit: 99, noteStart() {}, startLog: [] } : autonomyGate(state, nowMs, { capacity: CAP });
  const starts = gate.allow ? pickNext(plan, state.jobs, Math.min(Number(process.env.MEGA_MAX_ACTIVE) || LIMITS.maxActive, gate.maxActive ?? Infinity)).slice(0, gate.limit) : [];
  for (const p of starts) { state.jobs.push(newJob({ id: p.id, nowMs })); gate.noteStart(p.id); log(`${p.id}: masuk jalur produksi`); }
  for (const job of state.jobs) {
    if (job.phase === 'awaiting_owner') { syncOwner(job); }
    if (!['queued', 'running', 'rendering', 'awaiting_owner'].includes(job.phase)) continue;
    const item = plan.find((p) => p.id === job.id);
    if (!item) { job.phase = 'blocked'; job.blockReason = 'butir rencana hilang'; continue; }
    const facts = await gatherFacts(job, item, nowMs);
    const { job: next, actions } = step(job, facts);
    Object.assign(job, next);
    try { await applyActions(job, actions, plan); } finally { if (!DRY) writeState(state); } // simpan per job: galat di job lain tidak boleh membuat tahap dibuat dua kali
  }
  if (!DRY) writeState(state);
  return state;
}

export function statusLines(state = readState()) {
  return state.jobs.map((x) => `${x.id} ${x.phase}${x.phase === 'running' ? ' ' + STAGES[x.stageIndex] : ''}${x.qaLoops ? ` qa×${x.qaLoops}` : ''}${x.blockReason ? ' — ' + x.blockReason : ''}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (a.includes('--status')) { console.log(statusLines().join('\n') || '(kosong)'); process.exit(0); }
  const watch = a.includes('--watch'); const ms = Number(arg('--interval', 20)) * 1000;
  if (!(await waitForPaperclip(API, { log, maxMs: watch ? 20 * 60_000 : 0 })) && watch) { log('Paperclip tidak siap; keluar'); process.exit(1); }
  const lock = acquireLock(ROOT, 'megaclass-orchestrator');
  if (!lock.ok) { console.error(`orkestrator Mega Class sudah berjalan (pid ${lock.pid})`); process.exit(1); }
  const tick = async () => { try { await once(); writeHeartbeat(ROOT, 'megaclass-orchestrator', { ok: true, paperclipOk: true, intervalMs: ms }); } catch (e) { log('galat: ' + String(e.message ?? e).slice(0, 300)); writeHeartbeat(ROOT, 'megaclass-orchestrator', { ok: false, paperclipOk: !isConnectionError(e.message), error: String(e.message ?? e).slice(0, 160), intervalMs: ms }); } };
  if (!watch) { await tick(); releaseLock(lock.file); process.exit(0); }
  // Satu tick pada satu waktu: render video memakan menit, dan setInterval tanpa penjaga membuat tick tumpang tindih sehingga tahap QA/render ganda (6 issue QA dalam 20 dtk, 11 Nov 2026).
  let ticking = false; const guarded = async () => { if (ticking) return; ticking = true; try { await tick(); } finally { ticking = false; } };
  await guarded(); setInterval(guarded, ms); process.on('SIGINT', () => { releaseLock(lock.file); process.exit(0); });
}

/** Format talent-studio: HyperFrames (studio + talent + kartu) → MP4 bersuara; frame per adegan dan contact-sheet diambil dari MP4 untuk QA. Gagal = galat (tanpa WebM cadangan). */
async function renderTalentJob(job, planItem, f) {
  const storyboard = readJson(f.storyboard); const brief = readJson(f.brief);
  if (!storyboard || !brief) return { ok: false, errors: ['storyboard.json atau brief.json tidak terbaca'] };
  try {
    const { renderTalentVideo } = await import('./talent-render.mjs');
    const r = await renderTalentVideo({ storyboard, brief, plan: planItem, name: job.id, outDir: f.renderDir, quality: process.env.MEGA_VIDEO_QUALITY || 'standard', log });
    writeFileSync(f.checks, JSON.stringify({ ok: r.ok, errors: r.errors, warnings: r.warnings, fingerprint: r.fingerprint }, null, 2) + String.fromCharCode(10));
    return { ok: r.ok, errors: r.errors, warnings: r.warnings };
  } catch (e) { return { ok: false, errors: ['render talent galat: ' + String(e.message ?? e).slice(0, 300)] }; }
}
