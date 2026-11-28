// inspect.mjs — READ-ONLY inspection endpoints for the Office View dock (agent "memory", approvals, produced files).
// Only GET. Paperclip is read through GET as well. File access is confined to workspace/agent (no traversal), whitelisted extensions.
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { sendVideo } from './video-range.mjs';
import path from 'node:path';
import { activityTimeline } from './status.mjs';
import { summarizeProduction, productionStatus, cleanTitle, applyLive } from './production.mjs';
import { buildUsageReport } from '../../scripts/usage-report.mjs';
import { groupByPeriod, perContent, dayOf } from '../../scripts/usage-core.mjs';
import { loadQueue } from '../../scripts/engagement/reply-queue.mjs';
import { readPlan, summarizePlan } from '../../scripts/megaclass/plan-store.mjs';
import { readLeads, summarizeLeads, MEGACLASS_DIR } from '../../scripts/megaclass/leads.mjs';
import { ownerQueue, publishView, readDecisions, readLedger, readSettings } from '../../scripts/megaclass/owner-gate.mjs';
import { weekKey } from '../../scripts/megaclass/publish-core.mjs';
import { STAGES } from '../../scripts/megaclass/pipeline-core.mjs';
import { readMetrics, latestMetrics, diagnose } from '../../scripts/megaclass/metrics.mjs';
import { experimentReport, needsPlanning } from '../../scripts/megaclass/planning.mjs';
import { CONTENT_RE, RUN_KEY_RE, runDirOf, runKeyFor, latestRunKey, listRevisions, masterIdentifierOf, labelOf, revisionOf } from '../../scripts/run-registry.mjs';

const TEXT_EXT = new Set(['.json', '.md', '.txt']);
const IMG_EXT = new Set(['.png']);
const MAX_TEXT = 300 * 1024;
const MAX_IMG = 4 * 1024 * 1024;

/** Pure: resolve `rel` under `root`; null when it escapes the root or has a disallowed extension. */
export function safeJoin(root, rel, exts) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) return null;
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + path.sep)) return null;
  return exts.has(path.extname(abs).toLowerCase()) ? abs : null;
}

/** Pure: production id from a stage/master issue title ("EDU-27 · Verifier (…)" or "Produksi: …"). */
export function productionOf(title) {
  const m = String(title ?? '').match(/^(EDU-\d+)\s·\s([A-Za-z]+)/);
  return m ? { production: m[1], stage: m[2] } : null;
}

/** Pure: classify a Paperclip comment for display. */
export function commentKind(c, agentNames) {
  if (c.authorType === 'system') return { from: 'Sistem', kind: 'system' };
  if (c.authorAgentId) return { from: agentNames.get(c.authorAgentId) ?? 'Agen', kind: 'agent' };
  if (/^\[Orkestrator\]/.test(String(c.body ?? ''))) return { from: 'Orkestrator', kind: 'system' };
  return { from: 'Owner', kind: 'owner' };
}

export function createInspector({ base, outputRoot, cacheFile = null, stateFile = null, now = () => Date.now(), companyMatch = /edukasi/i }) {
  const api = async (p) => {
    const r = await fetch(base + '/api' + p);
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { j = null; }
    if (!r.ok || j === null) throw new Error(`Paperclip ${r.status}`);
    return j;
  };
  let cache = null; let cachedAt = 0;
  // Daftar SEMUA issue Paperclip (ratusan, beberapa MB) dipakai board, produksi, dan master: satu panggilan dibagi dalam jendela 6 dtk (dan permintaan serentak digabung).
  let issuesMemo = null;
  const issuesCached = async () => {
    if (issuesMemo && now() - issuesMemo.at < 6000) return issuesMemo.p;
    const { companyId } = await ctx();
    const p = api(`/companies/${companyId}/issues`).catch((e) => { issuesMemo = null; throw e; });
    issuesMemo = { at: now(), p };
    return p;
  };
  // Dokumen handoff hanya berubah bila issue master berubah (updatedAt): jangan memanggil Paperclip per konten pada setiap muat ulang papan.
  const handoffMemo = new Map();
  async function handoffOf(master) {
    const c = handoffMemo.get(master.id);
    if (c && c.upd === master.updatedAt && (c.handoff || now() - c.at < 30_000)) return c.handoff;
    let handoff = null;
    try { const dl = await api(`/issues/${master.id}/documents`); const d = (Array.isArray(dl) ? dl : dl.documents ?? []).find((x) => x.key === 'handoff'); if (d) { try { handoff = JSON.parse(d.body); } catch { handoff = {}; } } } catch { /* tanpa dokumen */ }
    handoffMemo.set(master.id, { upd: master.updatedAt, at: now(), handoff });
    return handoff;
  }
  async function ctx() {
    if (cache && now() - cachedAt < 8000) return cache;
    const company = (await api('/companies')).find((c) => companyMatch.test(c.name));
    if (!company) throw new Error('company EdukasiAI tidak ditemukan');
    const agents = await api(`/companies/${company.id}/agents`);
    cache = { companyId: company.id, companyName: company.name, agents, names: new Map(agents.map((a) => [a.id, a.name])) };
    cachedAt = now();
    return cache;
  }

  async function agentView(name) {
    const { companyId, agents, names } = await ctx();
    const agent = agents.find((a) => a.name.toLowerCase() === String(name).toLowerCase());
    if (!agent) return { status: 404, body: { error: 'agent tidak ada' } };
    const runs = (await api(`/companies/${companyId}/heartbeat-runs?limit=80`)).filter((r) => r.agentId === agent.id);
    const active = runs.find((r) => r.status === 'running') ?? null;
    // Jejak aktivitas: run yang sedang berjalan; bila tidak ada, run terbaru (apa pun statusnya) yang punya jejak (maks. 4 percobaan).
    const candidates = active ? [active] : runs.filter((r) => r.status !== 'scheduled_retry').slice(0, 4);
    let timeline = []; let logRun = null;
    for (const r of candidates) {
      try { const t = activityTimeline((await api(`/heartbeat-runs/${r.id}/log`))?.content, 30); if (t.length) { timeline = t; logRun = r; break; } } catch { /* log belum tersedia */ }
    }
    const issues = await api(`/companies/${companyId}/issues`);
    const mine = issues.filter((i) => i.assigneeAgentId === agent.id).sort((x, y) => Date.parse(y.updatedAt ?? 0) - Date.parse(x.updatedAt ?? 0));
    const current = mine.find((i) => ['in_progress', 'todo'].includes(i.status)) ?? mine[0] ?? null;
    let comments = [];
    if (current) {
      try { comments = (await api(`/issues/${current.id}/comments`)).filter((c) => c.authorAgentId === agent.id).slice(0, 5).map((c) => ({ at: c.createdAt, body: String(c.body ?? '').slice(0, 600) })); } catch { /* tanpa komentar */ }
    }
    return {
      status: 200,
      body: {
        agent: { name: agent.name, role: agent.role, title: agent.title, status: agent.status, adapterType: agent.adapterType, model: agent.adapterConfig?.model ?? null, pauseReason: agent.pauseReason ?? null },
        working: active ? { runId: active.id, startedAt: active.startedAt, elapsedMs: now() - Date.parse(active.startedAt ?? now()) } : null,
        issue: current ? { id: current.id, identifier: current.identifier, title: current.title, status: current.status, description: String(current.description ?? '').slice(0, 4000) } : null,
        timeline,
        timelineFrom: logRun ? { runId: logRun.id, status: logRun.status, live: !!active } : null,
        runs: runs.filter((r) => r.status !== 'scheduled_retry').slice(0, 8).map((r) => ({ id: r.id, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt, error: r.error ? String(r.error).slice(0, 160) : null })),
        comments,
      },
    };
  }

  async function divisionSummaryView() {
    const { companyId, companyName, agents } = await ctx();
    const [runs, issues] = await Promise.all([
      api(`/companies/${companyId}/heartbeat-runs?limit=200`),
      issuesCached(),
    ]);
    const mapped = agents.map((agent) => {
      const ownRuns = runs.filter((r) => r.agentId === agent.id).sort((a, b) => Date.parse(b.startedAt ?? b.createdAt ?? 0) - Date.parse(a.startedAt ?? a.createdAt ?? 0));
      const active = ownRuns.find((r) => ['queued', 'running'].includes(r.status)) ?? null;
      const latest = ownRuns.find((r) => r.status !== 'scheduled_retry') ?? null;
      const issue = issues.filter((i) => i.assigneeAgentId === agent.id).sort((a, b) => Date.parse(b.updatedAt ?? 0) - Date.parse(a.updatedAt ?? 0)).find((i) => ['in_progress', 'todo', 'in_review'].includes(i.status)) ?? null;
      return {
        name: agent.name, role: agent.role, title: agent.title, status: agent.status,
        adapterType: agent.adapterType, model: agent.adapterConfig?.model ?? null,
        working: active ? { status: active.status, startedAt: active.startedAt ?? active.createdAt ?? null } : null,
        issue: issue ? { identifier: issue.identifier, title: String(issue.title ?? '').slice(0, 180), status: issue.status } : null,
        latestRun: latest ? { status: latest.status, startedAt: latest.startedAt ?? latest.createdAt ?? null, error: latest.error ? String(latest.error).slice(0, 160) : null } : null,
      };
    });
    return { status: 200, body: { company: companyName, generatedAt: new Date(now()).toISOString(), agents: mapped } };
  }

  async function approvalsView() {
    const { companyId, names, agents } = await ctx();
    const issues = (await api(`/companies/${companyId}/issues`)).filter((i) => i.status === 'in_review').sort((x, y) => Date.parse(y.updatedAt ?? 0) - Date.parse(x.updatedAt ?? 0));
    let job = null;
    if (stateFile) { try { const s = JSON.parse((await readFile(stateFile, 'utf8')).replace(/^﻿/, '')); job = s.job ? { identifier: s.job.identifier, phase: s.job.phase, stageIndex: s.job.stageIndex } : null; } catch { /* belum ada */ } }
    return {
      status: 200,
      body: {
        job,
        items: issues.map((i) => ({ id: i.id, identifier: i.identifier, title: i.title, updatedAt: i.updatedAt, assignee: names.get(i.assigneeAgentId) ?? null, package: /^(Produksi:|Revisi )/.test(String(i.title ?? '')), internal: /^EDU-[0-9]+ · [A-Za-z]+/.test(String(i.title ?? '')), ...(productionOf(i.title) ?? {}) })),
        agents: agents.map((a) => a.name),
      },
    };
  }

  /** Papan Admin Publikasi (baca-saja): status.json yang ditulis pekerja, ditambah riwayat ledger terakhir. */
  async function autopostView() {
    const dir = path.join(outputRoot, 'autopost');
    const status = await readJsonSafe(path.join(dir, 'status.json'));
    const ledger = (await readJsonSafe(path.join(dir, 'ledger.json'))) ?? [];
    const recent = ledger.slice(-12).reverse().map((e) => ({ content: e.content, platform: e.platform, mode: e.mode, status: e.status, at: e.at, error: e.error ? String(e.error).slice(0, 160) : null }));
    return { status: 200, body: { status, recent } };
  }

  /** Admin Publikasi Mega Class: bentuk sama dengan autopostView supaya kartu dan karakter dipakai ulang. Baca-saja. */
  async function megaPublisherView() {
    const settings = readSettings(); const ledger = readLedger(); const nowMs = now();
    const posted = ledger.filter((e) => e.mode === 'live' && ['diposting', 'sedang_diposting', 'tidak_pasti'].includes(e.status));
    const platforms = {};
    for (const p of ['instagram', 'tiktok', 'threads']) {
      const mine = posted.filter((e) => e.platform === p).map((e) => Date.parse(e.at)).sort((a, b) => b - a);
      platforms[p] = { live: !!settings.platforms?.[p]?.live, lastPostAt: mine[0] ? new Date(mine[0]).toISOString() : null, nextAllowedAt: mine[0] ? new Date(mine[0] + settings.minGapHours * 3_600_000).toISOString() : null, postedTotal: mine.length };
    }
    const wk = weekKey(nowMs, settings.utcOffsetMinutes);
    const weekCount = posted.filter((e) => weekKey(Date.parse(e.at), settings.utcOffsetMinutes) === wk).length;
    const view = publishView({ now: nowMs });
    const status = { at: new Date(nowMs).toISOString(), paused: settings.paused, cooldownHours: settings.minGapHours, approvedWaiting: readPlan().filter((i) => i.status === 'disetujui').length, platforms, week: { count: weekCount, max: settings.maxPerWeek }, next: view.next, calendar: view.calendar };
    const recent = ledger.slice(-12).reverse().map((e) => ({ content: e.content, platform: e.platform, mode: e.mode, status: e.status, at: e.at }));
    return { status: 200, body: { status, recent } };
  }

  /** OB (kebersihan): status dari workspace/agent/ob/status.json. Baca-saja. */
  async function obView() {
    const dir = path.join(MEGACLASS_DIR, '..', 'ob');
    const s = await readJsonSafe(path.join(dir, 'status.json')); const history = (await readJsonSafe(path.join(dir, 'history.json'))) ?? [];
    return { status: 200, body: { status: s ? { at: s.at, phase: s.phase, thought: s.thought, freeC: s.freeC, freeD: s.freeD, lastRun: s.lastRun ? { at: s.lastRun.at, summary: s.lastRun.summary, freedBytes: s.lastRun.freedBytes, rules: (s.lastRun.rules ?? []).map((r) => ({ label: r.label, removed: r.removed, bytes: r.bytes, skipped: r.skipped })) } : null } : null, history: history.slice(-14) } };
  }

  /** Papan Kantor Otonom (baca-saja): status keputusan, brief otomatis terakhir, dan profil audiens dari analitik akun. */
  // Pemakaian token seluruh divisi sejak run pertama. Agregasi mahal (ratusan run), jadi di-cache 2 menit.
  let usageMemo = null; let usageAt = 0;
  // period = hari|minggu|bulan (pengelompokan deret waktu); range = hari-ini|7|30|semua (batas untuk daftar per konten). Baris mentah tidak dikirim ke browser.
  async function usageView(period = 'hari', range = 'semua', division = '') {
    if (!usageMemo || now() - usageAt > 120_000) { usageMemo = await buildUsageReport(base + '/api'); usageAt = now(); }
    const per = ['hari', 'minggu', 'bulan'].includes(period) ? period : 'hari';
    const back = { 'hari-ini': 0, 7: 6, 30: 29 }[range];
    const fromDay = back === undefined ? '' : dayOf(new Date(now() - back * 86_400_000).toISOString());
    const scoped = division ? usageMemo.divisions.filter((d) => companyMatch.test(d.division)) : usageMemo.divisions;
    const divisions = scoped.map(({ rows, ...v }) => ({ ...v, period: per, range, series: groupByPeriod(rows ?? [], per).slice(-60), contents: perContent(rows ?? [], fromDay).slice(0, 200), inRange: groupByPeriod((rows ?? []).filter((r) => !fromDay || r.d >= fromDay), 'bulan').reduce((a, x) => ({ total: a.total + x.total, runs: a.runs + x.runs, wasted: a.wasted + x.wasted }), { total: 0, runs: 0, wasted: 0 }) }));
    return { status: 200, body: { ...usageMemo, divisions } };
  }
  async function autonomyView() {
    const dir = path.join(outputRoot, 'autonomy');
    const status = await readJsonSafe(path.join(dir, 'status.json'));
    const log = (await readJsonSafe(path.join(dir, 'log.json'))) ?? [];
    const ins = await readJsonSafe(path.join(dir, 'insights.json'));
    const settings = await readJsonSafe(path.join(dir, 'settings.json'));
    return { status: 200, body: { status, settings, recent: log.slice(-8).reverse(), insights: ins ? { at: ins.at, source: ins.source, posts: (ins.posts ?? []).length, analysis: ins.analysis ?? null } : null } };
  }

  /** Antrean balasan komentar + ringkasan engagement untuk tab TV "Komentar". Isi mentah (nickname audiens), jadi rute ini TIDAK ada di daftar putih mode review. */
  // Mega Class LIVE: siapa mengerjakan apa SEKARANG (run aktif, tugas, aktivitas terakhir, model), tahap tiap job, dan kejadian terbaru. Hanya baca; diulang UI tiap 4 dtk.
  let liveMemo = null;
  async function tailEvents(abs, label, max = 40) {
    try { const t = await readFile(abs, 'utf8'); return t.slice(-12000).split('\n').filter((l) => /^\d{4}-\d\d-\d\dT/.test(l)).slice(-max).map((l) => ({ at: Date.parse(l.slice(0, 24)), src: label, text: l.slice(25).slice(0, 220) })); } catch { return []; }
  }
  // Stale-while-revalidate: Paperclip bisa lambat (RAM mepet, 6-15 dtk), jadi jawaban terakhir dikirim seketika dan pembaruan berjalan di latar; panggilan pertama menunggu.
  let liveBusy = null;
  async function megaLiveView() {
    if (liveMemo) { if (now() - liveMemo.at > 3000 && !liveBusy) liveBusy = buildLive().catch(() => {}).finally(() => { liveBusy = null; }); return { status: 200, body: { ...liveMemo.v, ageMs: now() - liveMemo.at } }; }
    return buildLive();
  }
  async function buildLive() {
    const co = (await api('/companies')).find((c) => c.name === 'Mega Class Digital');
    if (!co) return { status: 200, body: { agents: [], jobs: [], events: [], error: 'company Mega Class Digital tidak ditemukan' } };
    const [agents, runs, issues] = await Promise.all([api(`/companies/${co.id}/agents`), api(`/companies/${co.id}/heartbeat-runs?limit=25`), api(`/companies/${co.id}/issues?limit=40`)]);
    const t = (x) => Date.parse(x ?? 0) || 0;
    const out = [];
    for (const a of agents) {
      const mine = runs.filter((r) => r.agentId === a.id);
      const active = mine.find((r) => ['running', 'queued'].includes(r.status)) ?? null;
      const last = mine.find((r) => !['running', 'queued', 'scheduled_retry', 'cancelled'].includes(r.status)) ?? null;
      let activity = [];
      if (active) { try { activity = activityTimeline((await api(`/heartbeat-runs/${active.id}/log`))?.content, 5); } catch { /* log belum ada */ } }
      const open = issues.filter((i) => i.assigneeAgentId === a.id && ['in_progress', 'todo'].includes(i.status)).sort((x, y) => t(y.updatedAt) - t(x.updatedAt))[0] ?? null;
      out.push({ name: a.name, status: active ? 'working' : (a.status === 'error' ? 'error' : a.status === 'paused' ? 'paused' : 'idle'), adapter: a.adapterType, model: a.adapterConfig?.model ?? null,
        task: open?.title ? cleanTitle(open.title) : null, startedAt: active ? (active.startedAt ?? active.createdAt) : null, activity,
        last: last ? { status: last.status, at: last.finishedAt ?? last.startedAt, error: last.error ? String(last.error).replace(/\s+/g, ' ').slice(0, 140) : null } : null });
    }
    const state = (await readJsonSafe(path.join(MEGACLASS_DIR, 'pipeline-state.json'))) ?? { jobs: [] };
    const jobs = (state.jobs ?? []).map((j) => ({ id: j.id, phase: j.phase, stageIndex: j.stageIndex, stage: STAGES[j.stageIndex] ?? null, stageStartedMs: j.stageStartedMs ?? null, qaLoops: j.qaLoops ?? 0, invalid: j.invalid ?? 0, attempts: j.attempts ?? 0, blockReason: j.blockReason ?? null, history: (j.history ?? []).slice(-4) }));
    const root = path.join(MEGACLASS_DIR, '..', '..', '..');
    const events = [...(await tailEvents(path.join(root, 'workspace', 'mega-orch.log'), 'pipeline')), ...(await tailEvents(path.join(root, 'reports', 'failover-megaclassdigital.log'), 'model'))]
      .filter((e) => Number.isFinite(e.at)).sort((x, y) => y.at - x.at).slice(0, 40);
    const v = { nowMs: Date.now(), agents: out, jobs, events };
    liveMemo = { at: now(), v };
    return { status: 200, body: v };
  }

  // Mega Class: rencana tersimpan + ringkasan lead (hanya baca; berkas di workspace/agent/megaclass).
  async function megaclassView() {
    const items = readPlan(); const leads = readLeads(); const leadSum = summarizeLeads(leads);
    const state = (await readJsonSafe(path.join(MEGACLASS_DIR, 'pipeline-state.json'))) ?? { jobs: [] };
    const rows = readMetrics(); const latest = latestMetrics(rows);
    const stateMtime = (await stat(path.join(MEGACLASS_DIR, 'pipeline-state.json')).catch(() => null))?.mtimeMs ?? null; // penanda macet untuk talent di Office View
    let notes = null; try { const lines = (await readFile(path.join(MEGACLASS_DIR, 'manager-notes.jsonl'), 'utf8')).trim().split('\n'); notes = JSON.parse(lines[lines.length - 1]); } catch { /* belum ada */ }
    const need = needsPlanning(items);
    // Papan TV Mega: tiga konten terbaru dengan sampul, bentuknya sama dengan papan EdukasiAI. Hanya isi Mega Class.
    const KEY = { tayang: 'live', menunggu: 'menunggu_approval', disetujui: 'disetujui', produksi: 'berjalan', ditolak: 'perlu_revisi', dinilai: 'live' };
    const board = [];
    for (const it of items.slice().sort((a, b) => b.id.localeCompare(a.id)).slice(0, 3)) {
      const dir = path.join(MEGACLASS_DIR, 'runs', it.id); const job = (state.jobs ?? []).find((x) => x.id === it.id);
      const render = await readJsonSafe(path.join(dir, 'render', 'render-result.json')); const brief = await readJsonSafe(path.join(dir, 'brief.json'));
      const key = job?.phase === 'blocked' ? 'terblokir' : KEY[it.status ?? 'rencana'] ?? 'draf';
      board.push({ id: it.id, prod: it.id, title: String(brief?.hook ?? it.angle ?? it.id).slice(0, 140), status: { key, platforms: it.platforms ?? [] }, slides: render?.files?.length ?? 0, cover: render?.files?.[0] ? `megaclass/runs/${it.id}/render/${render.files[0]}` : null });
    }
    return { status: 200, body: {
      board,
      plan: { items, summary: summarizePlan(items) },
      leads: { summary: leadSum, recent: leads.slice(-10).reverse() },
      pipeline: { stateAtMs: stateMtime, jobs: (state.jobs ?? []).map((x) => ({ id: x.id, phase: x.phase, stage: x.phase === 'running' ? STAGES[x.stageIndex] ?? null : null, qaLoops: x.qaLoops ?? 0, remaining: x.remaining ?? [], blockReason: x.blockReason ?? null, history: (x.history ?? []).slice(-4) })), planning: { ...(state.planning ?? { phase: 'idle' }), needed: need.needed, week: need.week } },
      queue: ownerQueue({ plan: items }),
      results: { metrics: latest.slice(-30), diagnosis: diagnose(items, rows, leadSum.byContent), experiments: experimentReport(items, rows, leadSum.byContent), managerNotes: notes },
      publish: publishView({ plan: items }),
    } };
  }
  /** Semua keluaran satu konten Mega Class (brief, desain/storyboard, QA, hasil render, keputusan, ledger) untuk tab TV per agen. Hanya dibaca. */
  async function megaContentView(id) {
    if (!/^MC-[0-9]{3,4}$/.test(id ?? '')) return { status: 400, body: { error: 'kode konten tidak valid' } };
    const dir = path.join(MEGACLASS_DIR, 'runs', id); const item = readPlan().find((x) => x.id === id) ?? null;
    if (!item) return { status: 404, body: { error: 'konten tidak ada di rencana' } };
    const J = (f) => readJsonSafe(path.join(dir, f));
    const render = await readJsonSafe(path.join(dir, 'render', 'render-result.json'));
    const state = (await readJsonSafe(path.join(MEGACLASS_DIR, 'pipeline-state.json'))) ?? { jobs: [] };
    const job = (state.jobs ?? []).find((x) => x.id === id) ?? null;
    let archive = []; try { archive = (await readdir(path.join(dir, 'arsip'))).slice(-12); } catch { /* belum ada */ }
    return { status: 200, body: { id, item, job: job ? { phase: job.phase, stage: job.phase === 'running' ? STAGES[job.stageIndex] ?? null : null, qaLoops: job.qaLoops ?? 0, blockReason: job.blockReason ?? null, remaining: job.remaining ?? [], history: (job.history ?? []).slice(-8) } : null,
      brief: await J('brief.json'), design: await J('design.json'), storyboard: await J('storyboard.json'), qa: await J('qa-result.json'), checks: await J('checks.json'), render,
      video: Boolean(render?.video), decisions: readDecisions().filter((d) => d.content === id || d.id === id).slice(-6), ledger: readLedger().filter((e) => e.content === id).slice(-6), archive } };
  }
  async function repliesView() {
    const dir = path.join(outputRoot, 'engagement');
    const { queue } = loadQueue(dir);
    const byVideo = await readJsonSafe(path.join(dir, 'comments-by-video.json'));
    const ins = await readJsonSafe(path.join(outputRoot, 'autonomy', 'insights.json'));
    const posts = (ins?.posts ?? []).slice(0, 8).map((x) => ({ title: String(x.title ?? '').slice(0, 90), views: x.views ?? null, likes: x.likes ?? null, comments: x.comments ?? null }));
    const counts = {}; for (const x of queue) counts[x.state] = (counts[x.state] ?? 0) + 1;
    return { status: 200, body: { queue, counts, videos: (byVideo?.videos ?? []).slice(0, 12), videosAt: byVideo?.at ?? null, posts, postsAt: ins?.at ?? null } };
  }

  async function issueView(id) {
    const { names } = await ctx();
    const issue = await api(`/issues/${encodeURIComponent(id)}`);
    const comments = (await api(`/issues/${encodeURIComponent(id)}/comments`)).reverse().map((c) => ({ ...commentKind(c, names), at: c.createdAt, body: String(c.body ?? '').slice(0, 1500) }));
    let documents = [];
    try { const dl = await api(`/issues/${encodeURIComponent(id)}/documents`); documents = (Array.isArray(dl) ? dl : dl.documents ?? []).map((x) => x.key); } catch { /* tanpa daftar dokumen */ }
    return { status: 200, body: { id, identifier: issue.identifier, title: issue.title, status: issue.status, description: String(issue.description ?? '').slice(0, 4000), assignee: names.get(issue.assigneeAgentId) ?? null, documents, comments, ...(productionOf(issue.title) ?? {}) } };
  }

  const readJsonSafe = async (abs) => { try { return JSON.parse((await readFile(abs, 'utf8')).replace(/^﻿/, '')); } catch { return null; } };
  // Kode konten (EDU-49) tidak berubah; revisi berada di runs/EDU-49/revision-N. "prod" dari UI = kode konten; "rev" opsional memilih versi (default terbaru).
  function resolveRun(prod, rev) {
    if (!CONTENT_RE.test(prod ?? '')) return null;
    const revs = listRevisions(outputRoot, prod);
    const wanted = rev !== undefined && rev !== '' && Number.isInteger(Number(rev)) ? Number(rev) : null;
    const runKey = wanted !== null && (wanted === 0 || revs.includes(wanted)) ? runKeyFor(prod, wanted) : latestRunKey(outputRoot, prod);
    return { contentId: prod, runKey, masterIdentifier: masterIdentifierOf(outputRoot, runKey), versions: [0, ...revs].map((n) => ({ rev: n, label: n === 0 ? 'asli' : `revisi ${n}` })) };
  }
  async function listRender(runKey) {
    const dir = path.join(runDirOf(outputRoot, runKey), 'render');
    return (await readdir(dir).catch(() => [])).filter((f) => /[.](png|json)$/.test(f)).map((f) => `runs/${runKey}/render/${f}`);
  }
  // Penahanan gambar asli (assets-hold.json berisi null bila tidak ada): daftar gambar yang belum terambil.
  async function readHold(dir) {
    const h = await readJsonSafe(path.join(dir, 'assets-hold.json'));
    return h && Array.isArray(h.missing) && h.missing.length ? h : null;
  }
  // Putaran QA yang sudah diarsipkan (runs/<ID>/arsip/qa-putaran-N-*/qa-result.json): riwayat kenapa revisi terjadi.
  async function readQaHistory(dir) {
    const base = path.join(dir, 'arsip');
    const out = [];
    for (const e of (await readdir(base, { withFileTypes: true }).catch(() => [])).filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const q = await readJsonSafe(path.join(base, e.name, 'qa-result.json'));
      if (!q) continue;
      out.push({ round: e.name, passed: q.passed === true, returnTo: [].concat(q.returnTo ?? []), fromScratch: q.fromScratch === true, notes: (Array.isArray(q.notes) ? q.notes : [q.notes]).filter(Boolean).map((n) => String(n).slice(0, 320)).slice(0, 8) });
    }
    return out;
  }
  // Slide versi sebelumnya sebagai cadangan tampilan selama versi sekarang belum punya render (mis. revisi ditahan menunggu gambar). Selalu diberi label.
  async function prevSlidesFor(contentId, runKey) {
    const cur = revisionOf(runKey);
    const revs = [0, ...listRevisions(outputRoot, contentId)].filter((n) => n < cur).sort((a, b) => b - a);
    for (const n of revs) {
      const files = (await listRender(runKeyFor(contentId, n))).filter((x) => /slide-[0-9]+[.]png$/.test(x)).sort();
      if (files.length) return { label: n === 0 ? 'versi asli' : `revisi ${n}`, files };
    }
    return null;
  }
  async function masterOf(masterIdentifier, issues = null) {
    const master = (issues ?? (await issuesCached())).find((i) => i.identifier === masterIdentifier) ?? null;
    const handoff = master && !['cancelled', 'backlog'].includes(master.status) ? await handoffOf(master) : null;
    return { master, handoff };
  }
  async function activeJob() {
    if (!stateFile) return null;
    const s = await readJsonSafe(stateFile);
    return s?.job ?? null;
  }
  /** Job aktif (terdepan atau di jalur paralel) untuk sebuah issue master. */
  async function activeJobFor(masterIdentifier, stateObj = undefined) {
    if (!stateFile) return null;
    const s = stateObj !== undefined ? stateObj : await readJsonSafe(stateFile);
    const live = [s?.job, ...(s?.followers ?? [])].find((j) => j && j.identifier === masterIdentifier);
    if (live) return live;
    // Job yang sudah TERBLOKIR dipindah ke riwayat: tetap tampil sebagai "terblokir" (dengan alasannya), bukan "draf" yang menyesatkan.
    const past = (s?.history ?? []).filter((j) => j && j.identifier === masterIdentifier).sort((a, b) => (b.endedMs ?? 0) - (a.endedMs ?? 0))[0];
    return past && past.phase === 'blocked' ? past : null;
  }
  async function productionView(prod, rev) {
    const run = resolveRun(prod, rev);
    if (!run) return { status: 400, body: { error: 'id produksi tidak valid' } };
    const { runKey, masterIdentifier } = run;
    const dir = runDirOf(outputRoot, runKey);
    const [research, verification, carousel, design, qaAcc, qaMain, visualQa, order] = await Promise.all([
      readJsonSafe(path.join(dir, 'research-output.json')), readJsonSafe(path.join(dir, 'verification-result.json')), readJsonSafe(path.join(dir, 'carousel.json')),
      readJsonSafe(path.join(dir, 'carousel-design.json')), readJsonSafe(path.join(dir, 'qa-result.json.accepted')), readJsonSafe(path.join(dir, 'qa-result.json')),
      readJsonSafe(path.join(dir, 'render', 'visual-qa.json')), readJsonSafe(path.join(outputRoot, 'orders', `${masterIdentifier}.json`)),
    ]);
    let master = null; let handoff = null; let paperclipOk = true;
    try { ({ master, handoff } = await masterOf(masterIdentifier)); } catch { paperclipOk = false; }
    const mt = async (f) => (await stat(path.join(dir, f)).catch(() => null))?.mtimeMs ?? null;
    const mtimes = { manager: (await stat(path.join(outputRoot, 'orders', `${masterIdentifier}.json`)).catch(() => null))?.mtimeMs ?? null, researcher: await mt('research-output.json'), verifier: await mt('verification-result.json'), copywriter: await mt('carousel.json'), designer: await mt('carousel-design.json'), qa: await mt('qa-result.json.accepted') ?? await mt('qa-result.json') };
    const hold = await readHold(dir);
    const qaHistory = await readQaHistory(dir);
    const hasRender = (await listRender(runKey)).some((x) => /slide-01[.]png$/.test(x));
    const fallbackSlides = hasRender ? null : await prevSlidesFor(run.contentId, runKey);
    const aj = await activeJobFor(masterIdentifier);
    const job = aj ? { ...aj, identifier: run.contentId } : null; // summarizeProduction mencocokkan job dengan kode konten
    const view = summarizeProduction({ prod: run.contentId, order, research, verification, carousel, design, qa: qaAcc ?? qaMain, visualQa, master, handoff, job, renderFiles: await listRender(runKey), hold, fallbackSlides, qaHistory, mtimes, paperclipOk });
    const posted = await readJsonSafe(path.join(runDirOf(outputRoot, runKey), 'posted.json'));
    const blockReason = aj?.phase === 'blocked' ? String(aj.blockReason ?? '').slice(0, 400) || null : null;
    return { status: 200, body: { ...view, blockReason, blockStage: aj?.phase === 'blocked' && aj.stageIndex >= 0 ? aj.stageIndex : null, status: applyLive(view.status, posted), posted: posted ?? null, runKey, revision: revisionOf(runKey), label: labelOf(runKey), versions: run.versions } };
  }
  /** Papan Tayang: tiga konten terbaru (versi terbaru tiap konten) dengan sampul dan status. */
  // Papan dibangun dari banyak berkas + Paperclip: hasilnya dipakai bersama selama 6 dtk (TV, dock, dan kanvas memuatnya bersamaan; permintaan serentak digabung).
  const boardMemo = new Map();
  function boardView(limit = 0) {
    const c = boardMemo.get(limit);
    if (c && now() - c.at < 6000) return c.p;
    const p = buildBoard(limit).catch((e) => { boardMemo.delete(limit); throw e; });
    boardMemo.set(limit, { at: now(), p });
    return p;
  }
  async function buildBoard(limit = 0) {
    const stateObj = stateFile ? await readJsonSafe(stateFile) : null;
    const dirs = (await readdir(path.join(outputRoot, 'runs'), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && CONTENT_RE.test(e.name));
    const withTime = await Promise.all(dirs.map(async (e) => {
      const key = latestRunKey(outputRoot, e.name);
      return { prod: e.name, runKey: key, t: (await stat(runDirOf(outputRoot, key)).catch(() => ({ mtimeMs: 0 }))).mtimeMs };
    }));
    const items = [];
    // Daftar penuh: SEMUA konten (tidak ada yang hilang dari TV), terbaru dibuat di atas. limit>0 = hanya yang paling baru aktif (papan di kanvas).
    let issueList = null;
    if (!limit) { try { issueList = await issuesCached(); } catch { issueList = null; } }
    const ordered = withTime.sort((a, b) => b.t - a.t);
    for (const { prod, runKey } of limit ? ordered.slice(0, limit) : ordered) {
      const masterIdentifier = masterIdentifierOf(outputRoot, runKey);
      const render = await listRender(runKey);
      const slides = render.filter((f) => /slide-[0-9]+[.]png$/.test(f)).sort();
      const carousel = await readJsonSafe(path.join(runDirOf(outputRoot, runKey), 'carousel.json'));
      const order = await readJsonSafe(path.join(outputRoot, 'orders', `${masterIdentifier}.json`));
      let master = null; let handoff = null; let unknown = false;
      try { ({ master, handoff } = await masterOf(masterIdentifier, issueList)); } catch { unknown = true; }
      const runStat = await stat(runDirOf(outputRoot, runKey)).catch(() => null);
      const orderStat = await stat(path.join(outputRoot, 'orders', `${masterIdentifier}.json`)).catch(() => null);
      const createdMs = Date.parse(master?.createdAt ?? '') || orderStat?.birthtimeMs || orderStat?.mtimeMs || runStat?.birthtimeMs || runStat?.mtimeMs || 0;
      const holdB = await readHold(runDirOf(outputRoot, runKey));
      const fbB = slides.length ? null : await prevSlidesFor(prod, runKey);
      items.push({ createdAt: createdMs ? new Date(createdMs).toISOString() : null,  prod, runKey, revision: revisionOf(runKey), label: labelOf(runKey), title: cleanTitle(carousel?.topic ?? order?.title ?? prod), cover: slides[0] ?? fbB?.files?.[0] ?? null, coverFrom: slides.length ? null : (fbB?.label ?? null), slides: slides.length, caption: carousel?.caption ? String(carousel.caption).split(String.fromCharCode(10))[0].slice(0, 140) : null, status: applyLive(productionStatus({ master, hasHandoff: !!handoff, job: await activeJobFor(masterIdentifier, stateObj), unknown, holdCount: holdB?.missing?.length ?? 0 }), await readJsonSafe(path.join(runDirOf(outputRoot, runKey), 'posted.json'))) });
    }
    if (!limit) items.sort((a, b) => Date.parse(b.createdAt ?? 0) - Date.parse(a.createdAt ?? 0));
    // Riwayat tidak boleh hilang dari TV: simpan snapshot terakhir yang baik. Saat Paperclip error, status per konten memakai snapshot (bukan "tidak diketahui");
    // saat disk/berkas tidak terbaca sama sekali (daftar kosong), kembalikan snapshot apa adanya dengan penanda stale.
    const snap = cacheFile ? await readJsonSafe(cacheFile) : null;
    const snapBy = new Map((snap?.items ?? []).map((i) => [i.prod, i]));
    for (const it of items) { const old = snapBy.get(it.prod); if (old && it.status?.key === 'tidak_diketahui' && old.status) { it.status = { ...old.status, stale: true }; } }
    if (!limit && cacheFile && items.length >= (snap?.items?.length ?? 0) && !items.some((i) => i.status?.stale)) {
      try { await writeFile(cacheFile, JSON.stringify({ savedAt: new Date().toISOString(), items }, null, 2)); } catch { /* snapshot kosmetik */ }
    }
    if (!items.length && snap?.items?.length) return { status: 200, body: { items: limit ? snap.items.slice(0, limit) : snap.items, stale: true, cachedAt: snap.savedAt } };
    return { status: 200, body: { items } };
  }

  async function filesView(prod, rev) {
    const run = RUN_KEY_RE.test(prod ?? '') ? { runKey: prod } : resolveRun(prod, rev);
    if (!run) return { status: 400, body: { error: 'id produksi tidak valid' } };
    const dir = runDirOf(outputRoot, run.runKey);
    const out = [];
    const walk = async (d, rel, depth) => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const r = `${rel}/${e.name}`;
        if (e.isDirectory() && depth === 0 && /^revision-[0-9]+$/.test(e.name)) continue; // revisi punya daftar sendiri
        if (e.isDirectory() && depth < 2) await walk(path.join(d, e.name), r, depth + 1);
        else if (e.isFile()) {
          const ext = path.extname(e.name).toLowerCase();
          if (TEXT_EXT.has(ext) || IMG_EXT.has(ext)) { const st = await stat(path.join(d, e.name)); out.push({ path: r, size: st.size, mtime: st.mtimeMs, kind: IMG_EXT.has(ext) ? 'image' : 'text' }); }
        }
      }
    };
    await walk(dir, `runs/${run.runKey}`, 0);
    return { status: 200, body: { files: out.sort((a, b) => a.path.localeCompare(b.path)) } };
  }

  /** Returns true when handled. */
  return async function handle(req, res, u, json, sendBuffer) {
    if (!u.pathname.startsWith('/api/inspect/')) return false;
    if (req.method !== 'GET') { json(res, 405, { error: 'hanya-baca' }); return true; }
    try {
      const p = u.pathname; const q = (k) => u.searchParams.get(k) ?? '';
      let r;
      if (p === '/api/inspect/agent') r = await agentView(q('name'));
      else if (p === '/api/inspect/division-summary') r = await divisionSummaryView();
      else if (p === '/api/inspect/approvals') r = await approvalsView();
      else if (p === '/api/inspect/autopost') r = await autopostView();
      else if (p === '/api/inspect/mega-publisher') r = await megaPublisherView();
      else if (p === '/api/inspect/ob') r = await obView();
      else if (p === '/api/inspect/autonomy') r = await autonomyView();
      else if (p === '/api/inspect/replies') r = await repliesView();
      else if (p === '/api/inspect/megaclass') r = await megaclassView();
      else if (p === '/api/inspect/megalive') r = await megaLiveView();
      else if (p === '/api/inspect/megacontent') r = await megaContentView(q('id'));
      else if (p === '/api/inspect/megavideo') {
        const id = q('id'); const rdir = /^MC-[0-9]{3,4}$/.test(id) ? path.join(MEGACLASS_DIR, 'runs', id, 'render') : null;
        const vfile = rdir ? String((await readJsonSafe(path.join(rdir, 'render-result.json')))?.video?.file ?? 'video.webm') : ''; // MP4 talent-studio/HyperFrames, bukan hanya WebM lama
        const abs = rdir && /^[A-Za-z0-9._-]+\.(mp4|webm)$/.test(vfile) ? path.join(rdir, vfile) : null;
        const st = abs ? await stat(abs).catch(() => null) : null;
        if (!st || !st.isFile() || st.size > 40 * 1024 * 1024) r = { status: 404, body: { error: 'video tidak ada' } };
        else { sendVideo(req, res, /\.mp4$/i.test(abs) ? 'video/mp4' : 'video/webm', st.size, (range) => createReadStream(abs, range)); return true; }
      }
      else if (p === '/api/inspect/usage') r = await usageView(q('period'), q('range'), q('division'));
      else if (p === '/api/inspect/issue') r = await issueView(q('id'));
      else if (p === '/api/inspect/files') r = await filesView(q('prod'), q('rev'));
      else if (p === '/api/inspect/board') r = await boardView(Math.min(50, Math.max(0, parseInt(q('limit'), 10) || 0)));
      else if (p === '/api/inspect/production') r = await productionView(q('prod'), q('rev'));
      else if (p === '/api/inspect/file') {
        const abs = safeJoin(outputRoot, q('path'), TEXT_EXT);
        const st = abs ? await stat(abs).catch(() => null) : null;
        r = !abs ? { status: 403, body: { error: 'path ditolak' } } : !st || !st.isFile() || st.size > MAX_TEXT ? { status: 404, body: { error: 'tidak ada atau terlalu besar' } } : { status: 200, body: { path: q('path'), body: await readFile(abs, 'utf8') } };
      } else if (p === '/api/inspect/image') {
        const abs = safeJoin(outputRoot, q('path'), IMG_EXT);
        const st = abs ? await stat(abs).catch(() => null) : null;
        if (!abs) r = { status: 403, body: { error: 'path ditolak' } };
        else if (!st || !st.isFile() || st.size > MAX_IMG) r = { status: 404, body: { error: 'tidak ada atau terlalu besar' } };
        else {
          // ETag dari ukuran+waktu ubah: browser memvalidasi (304, tanpa membaca/mengirim PNG 1-2 MB) alih-alih mengunduh ulang tiap DOM dibangun ulang.
          const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
          if (res.req?.headers?.['if-none-match'] === etag) { res.writeHead(304, { etag, 'cache-control': 'no-cache' }); res.end(); return true; }
          // ?download=1 -> diunduh sebagai SATU berkas gambar (nama: <produksi>-slide-NN.png), bukan gabungan.
          const name = path.basename(abs); const prodId = (q('path').match(/^runs[/](EDU-[0-9]+)[/]/) ?? [])[1];
          sendBuffer(res, 200, 'image/png', await readFile(abs), q('download') === '1' ? `${prodId ? prodId + '-' : ''}${name}` : undefined, etag);
          return true;
        }
      } else r = { status: 404, body: { error: 'rute tidak ada' } };
      json(res, r.status, r.body);
    } catch (e) { json(res, 502, { error: String(e?.message ?? e) }); }
    return true;
  };
}
