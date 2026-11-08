#!/usr/bin/env node
// orchestrator.mjs (Mega Class) — I/O untuk jalur produksi Mega Class Digital (company "Mega Class Digital", prefix MEG).
// Keputusan ada di pipeline-core.mjs (murni). Skrip ini hanya: membaca rencana tervalidasi, membuat issue tahap untuk agent,
// memeriksa keluaran dengan KODE (checks.mjs), merender (render.mjs), dan menyimpan keadaan. Tidak pernah memposting dan tidak memutuskan approval.
//   node scripts/megaclass/orchestrator.mjs --once | --watch [--interval 20] | --status | --dry-run
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, copyFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEGACLASS_DIR, readLeads } from './leads.mjs';
import { readMetrics } from './metrics.mjs';
import { readDecisions } from './owner-gate.mjs';
import { latestDecision } from './publish-core.mjs';
import { readOwnerNotes, notesContext } from './owner-notes.mjs';
import { needsPlanning, decidePlanning, mergeDraft, nextIds, renderManagerContext, planningDescription } from './planning.mjs';
import { readPlan, savePlan, setPlanStatus } from './plan-store.mjs';
import { DEFAULT_RULES } from './plan-core.mjs';
import { validate } from '../../schemas/validate.mjs';
import { checkStoryboard } from './storyboard-checks.mjs';
import { STAGES, STAGE_AGENT, STAGE_OUTPUT, newJob, step, pickNext, stageDescription, LIMITS } from './pipeline-core.mjs';
import { checkBrief, checkDesign, checkMegaQa, BRAND_DIR, loadConfig, loadTemplates } from './checks.mjs';
import { writeJsonAtomic, readJsonSafe } from '../safe-json.mjs';
import { writeHeartbeat, waitForPaperclip, isConnectionError, acquireLock, releaseLock } from '../heartbeat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RUNS = path.join(MEGACLASS_DIR, 'runs');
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
  return { dir: d, brief: path.join(d, 'brief.json'), design: path.join(d, 'design.json'), storyboard: path.join(d, 'storyboard.json'), qa: path.join(d, 'qa-result.json'), renderDir: path.join(d, 'render'), checks: path.join(d, 'checks.json'), templates: path.join(BRAND_DIR, 'templates.json'), skill: path.join(BRAND_DIR, '..', 'skills', 'storytelling-short', 'SKILL.md') };
}
const outFile = (id, stage) => path.join(runDir(id), STAGE_OUTPUT[stage].file);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** Periksa keluaran tahap dengan KODE. Mengembalikan { ok, errors, warnings, qaReturn, fatal } atau null bila berkas belum ada. */
export function checkOutput(id, stage, planItem) {
  const f = outFile(id, stage); if (!existsSync(f)) return null;
  const data = readJson(f); if (!data) return { ok: false, errors: [`${STAGE_OUTPUT[stage].file} bukan JSON yang valid`] };
  if (stage === 'scriptwriter') return checkBrief(data, planItem);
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

async function createStage(job, stage, feedback, plan) {
  const { company, agents, project } = await context();
  const ag = agents.find((x) => x.name === STAGE_AGENT[stage]); if (!ag) throw new Error(`agent ${STAGE_AGENT[stage]} tidak ada`);
  const item = plan.find((p) => p.id === job.id);
  const f = filesFor(job.id); mkdirSync(f.dir, { recursive: true });
  const description = stageDescription({ stage, item, files: { ...f, output: outFile(job.id, stage), videoNote: 'video.webm' }, feedback });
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
  const facts = { nowMs, stage: null, output: null, render: null, format: planItem?.format };
  if (job.phase === 'awaiting_owner') { const d = syncOwner(job); if (d) facts.ownerRevision = { to: d.to, note: d.note }; return facts; }
  if (job.phase === 'rendering') { facts.render = await doRender(job, planItem); return facts; }
  if (job.phase !== 'running' || !job.stageIssueId) return facts;
  const stage = STAGES[job.stageIndex];
  const issue = await j(`/issues/${job.stageIssueId}`);
  const { company } = await context();
  const runs = await j(`/companies/${company.id}/heartbeat-runs?limit=60`).catch(() => []);
  const mine = (Array.isArray(runs) ? runs : []).filter((r) => r.agentId === issue.assigneeAgentId && Date.parse(r.startedAt ?? r.createdAt ?? 0) >= (job.stageStartedMs ?? 0) - 5000);
  const active = mine.some((r) => ['running', 'queued'].includes(r.status));
  const last = mine.find((r) => !['cancelled', 'scheduled_retry'].includes(r.status));
  const failed = !active && !!last && ['failed', 'error', 'timed_out'].includes(last.status) && !['in_review', 'done'].includes(issue.status);
  facts.stage = { status: issue.status, failed, error: failed ? last.error : undefined };
  // Keluaran segar (ditulis sejak tahap mulai) dinilai bila issue sudah in_review/done/blocked ATAU file stabil >= 45 dtk (agent lupa complete_stage).
  const f = outFile(job.id, stage);
  if (existsSync(f)) {
    const st = statSync(f); const fresh = st.mtimeMs >= (job.stageStartedMs ?? 0) - 5000;
    if (fresh && (['in_review', 'done', 'blocked'].includes(issue.status) || nowMs - st.mtimeMs >= 45_000)) {
      facts.output = checkOutput(job.id, stage, planItem);
      if (facts.output && !['in_review', 'done', 'blocked'].includes(issue.status)) { facts.stage.status = 'in_review'; for (const r of mine.filter((x) => ['running', 'queued'].includes(x.status))) await j(`/heartbeat-runs/${r.id}/cancel`, jb('POST', {})).catch(() => {}); await j(`/issues/${job.stageIssueId}`, jb('PATCH', { status: 'in_review' })).catch(() => {}); }
    }
  }
  return facts;
}

async function doRender(job, planItem) {
  const f = filesFor(job.id);
  if (planItem?.format === 'video-faceless') {
    const { renderStoryboard } = await import('./video-scenes.mjs'); const storyboard = readJson(f.storyboard); const brief = readJson(f.brief);
    if (!storyboard || !brief) return { ok: false, errors: ['storyboard.json atau brief.json tidak terbaca'] };
    try { const r = await renderStoryboard({ storyboard, brief, plan: planItem, outDir: f.renderDir, log }); writeFileSync(f.checks, JSON.stringify({ ok: r.ok, errors: r.errors, warnings: r.warnings, fingerprint: r.fingerprint }, null, 2) + String.fromCharCode(10)); return { ok: r.ok, errors: r.errors, warnings: r.warnings }; }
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
      if (act.feedback || act.type === 'retryStage') archiveOutputs(job.id, STAGES.slice(idx), act.type === 'retryStage' ? 'ulang' : 'putaran');
      if (act.type === 'retryStage' && act.transient) await new Promise((r) => setTimeout(r, 5000));
      if (act.type === 'retryStage') {
        const { agents } = await context(); const ag = agents.find((x) => x.name === STAGE_AGENT[stage]);
        const cur = await j('/agents/' + ag.id); if (['error', 'paused'].includes(cur.status)) await j('/agents/' + ag.id + '/resume', jb('POST', {}));
        log(`${job.id}: ulang ${STAGE_AGENT[stage]} (${act.reason})`);
      }
      job.stageIssueId = await createStage(job, stage, act.feedback ?? null, plan);
      job.stageStartedMs = Date.now();
      setPlanStatus(job.id, 'produksi');
    } else if (act.type === 'render') log(`${job.id}: render`);
    else if (act.type === 'comment' && job.stageIssueId) await comment(job.stageIssueId, act.text).catch(() => {});
    else if (act.type === 'awaitOwner') { job.awaitedMs = Date.now(); setPlanStatus(job.id, 'menunggu'); log(`${job.id}: lolos QA, menunggu keputusan owner${act.remaining?.length ? ` (catatan tersisa: ${act.remaining.join('; ').slice(0, 160)})` : ''}`); }
    else if (act.type === 'block') log(`${job.id}: DIBLOKIR: ${act.reason}`);
  }
}

export const DRAFT_FILE = path.join(MEGACLASS_DIR, 'plan-draft.json');
export const NOTES_FILE = path.join(MEGACLASS_DIR, 'manager-notes.jsonl');

async function createPlanningIssue(week, feedback, plan) {
  const { company, agents, project } = await context();
  const ag = agents.find((x) => x.name === 'Manager'); if (!ag) throw new Error('agent Manager tidak ada');
  const config = loadConfig();
  const description = planningDescription({ context: [renderManagerContext({ items: plan, metricRows: readMetrics(), leads: readLeads(), config }), notesContext(readOwnerNotes())].filter(Boolean).join(String.fromCharCode(10, 10)), week, ids: nextIds(plan, 4), files: { draft: DRAFT_FILE, schema: path.join(ROOT, 'schemas', 'megaclass-plan.json') }, feedback, config });
  const made = await j(`/companies/${company.id}/issues`, jb('POST', { title: `Rencana konten ${week} (${new Date().toISOString().slice(11, 19)})`, description, status: 'todo', projectId: project.id, assigneeAgentId: ag.id }));
  let id = made?.id;
  if (!id) { const all = await j(`/companies/${company.id}/issues`).catch(() => []); id = (Array.isArray(all) ? all : all?.issues ?? []).filter((x) => String(x.title ?? '').startsWith(`Rencana konten ${week} (`) && !['cancelled', 'done'].includes(x.status)).sort((p, q) => Date.parse(q.createdAt ?? 0) - Date.parse(p.createdAt ?? 0))[0]?.id; }
  if (!id) throw new Error('issue perencanaan tidak terbaca setelah dibuat');
  log(`perencanaan ${week}: Manager diminta menyusun rencana`);
  return id;
}

async function planningFacts(pl, plan, nowMs) {
  const need = needsPlanning(plan, new Date(nowMs));
  const facts = { nowMs, needed: need.needed, week: need.week, stage: null, draft: null };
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
      const raw = readJson(DRAFT_FILE); const r = raw ? mergeDraft(plan, Array.isArray(raw) ? raw : raw.items) : { ok: false, errors: ['plan-draft.json bukan JSON yang valid'] };
      facts.draft = { ok: r.ok, errors: r.errors, items: r.items, notes: raw?.notes };
      if (facts.draft && !['in_review', 'done', 'blocked'].includes(issue.status)) facts.stage.status = 'in_review';
    }
  }
  return facts;
}

async function planningTick(state, plan, nowMs) {
  state.planning ??= { phase: 'idle', attempts: 0 };
  const facts = await planningFacts(state.planning, plan, nowMs);
  const { pl, actions } = decidePlanning(state.planning, facts);
  Object.assign(state.planning, pl);
  for (const act of actions) {
    if (DRY) { log('[dry-run] perencanaan ' + JSON.stringify(act).slice(0, 160)); continue; }
    if (act.type === 'createPlanning') { if (existsSync(DRAFT_FILE)) { mkdirSync(path.join(MEGACLASS_DIR, 'arsip-draf'), { recursive: true }); copyFileSync(DRAFT_FILE, path.join(MEGACLASS_DIR, 'arsip-draf', `draf-${Date.now()}.json`)); unlinkSync(DRAFT_FILE); } state.planning.issueId = await createPlanningIssue(act.week, act.feedback ?? null, plan); state.planning.startedMs = Date.now(); }
    else if (act.type === 'savePlan') {
      const r = savePlan(facts.draft.items, { rules: { ...DEFAULT_RULES } });
      if (!r.saved) { log('rencana gagal disimpan: ' + r.errors.join('; ')); state.planning.phase = 'idle'; continue; }
      if (facts.draft.notes) { mkdirSync(MEGACLASS_DIR, { recursive: true }); writeFileSync(NOTES_FILE, JSON.stringify({ at: new Date().toISOString(), notes: String(facts.draft.notes).slice(0, 2000) }) + '\n', { flag: 'a' }); }
      mkdirSync(path.join(MEGACLASS_DIR, 'arsip-draf'), { recursive: true }); copyFileSync(DRAFT_FILE, path.join(MEGACLASS_DIR, 'arsip-draf', `diterima-${Date.now()}.json`)); unlinkSync(DRAFT_FILE);
      log(`rencana diterima kode: ${facts.draft.items.length - plan.length} butir baru`);
    } else if (act.type === 'block') log('perencanaan DIBLOKIR: ' + act.reason);
  }
}

export async function once() {
  const state = readState(); let plan = readPlan(); const nowMs = Date.now();
  await planningTick(state, plan, nowMs); plan = readPlan();
  // Mulai konten baru bila slot kosong.
  for (const p of pickNext(plan, state.jobs)) { state.jobs.push(newJob({ id: p.id, nowMs })); log(`${p.id}: masuk jalur produksi`); }
  for (const job of state.jobs) {
    if (job.phase === 'awaiting_owner') { syncOwner(job); }
    if (!['queued', 'running', 'rendering', 'awaiting_owner'].includes(job.phase)) continue;
    const item = plan.find((p) => p.id === job.id);
    if (!item) { job.phase = 'blocked'; job.blockReason = 'butir rencana hilang'; continue; }
    const facts = await gatherFacts(job, item, nowMs);
    const { job: next, actions } = step(job, facts);
    Object.assign(job, next);
    await applyActions(job, actions, plan);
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
  await tick(); setInterval(tick, ms); process.on('SIGINT', () => { releaseLock(lock.file); process.exit(0); });
}
