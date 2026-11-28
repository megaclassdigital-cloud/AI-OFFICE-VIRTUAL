// Runner Hub: menjalankan agen (claude_local, codex_local, opencode_local) SATU per waktu dengan gerbang RAM.
// Beda utama dengan Paperclip: proses anak SELALU dibunuh bersama pohonnya saat batal/timeout (tidak ada proses yatim), tanpa Postgres,
// dan hasil akhir agen menjadi komentar agen pada issue. Argumen CLI mengikuti adapter Paperclip (MIT) agar perilaku agen sama.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { uuid } from './store.mjs';
import { directiveBlock } from '../insight/insight-core.mjs';
const DIRECTIVES_FILE = new URL('../../workspace/insight/directives.json', import.meta.url);

const REDACTED = '***REDACTED***';
const CODEX_VENDORED = path.resolve(import.meta.dirname, '../../tools/codex/codex.exe'); // salinan codex-cli 0.156.1 (dulu hanya ada di cache npx Paperclip)
const asNum = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
const jline = (l) => { try { return JSON.parse(l); } catch { return null; } };

/** Argumen + stdin menurut adapter. Murni (diuji). */
export function buildInvocation(agent, { prompt, instructions }) {
  const cfg = agent.adapterConfig ?? {};
  const type = agent.adapterType;
  const model = cfg.model ?? null;
  if (type === 'claude_local') {
    const args = ['--print', '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions'];
    if (model) args.push('--model', model);
    if (cfg.effort) args.push('--effort', String(cfg.effort));
    args.push('--max-turns', String(asNum(cfg.maxTurnsPerRun, 45)));
    if (cfg.instructionsFilePath && fs.existsSync(cfg.instructionsFilePath)) args.push('--append-system-prompt-file', cfg.instructionsFilePath);
    return { cmd: cfg.command || process.env.AAO_CLAUDE_BIN || 'claude', args, stdin: prompt, parse: parseClaude };
  }
  if (type === 'codex_local') {
    const args = ['exec', '--json'];
    if (cfg.dangerouslyBypassApprovalsAndSandbox !== false) args.push('--dangerously-bypass-approvals-and-sandbox');
    if (model) args.push('--model', model);
    if (cfg.modelReasoningEffort) args.push('-c', `model_reasoning_effort=${JSON.stringify(cfg.modelReasoningEffort)}`);
    args.push('-');
    return { cmd: cfg.command || process.env.AAO_CODEX_BIN || (fs.existsSync(CODEX_VENDORED) ? CODEX_VENDORED : 'codex'), args, stdin: `${instructions ? instructions + '\n\n' : ''}${prompt}`, parse: parseCodex };
  }
  if (type === 'opencode_local') {
    const args = ['run', '--format', 'json'];
    if (model) args.push('--model', model);
    return { cmd: cfg.command || process.env.AAO_OPENCODE_BIN || 'opencode', args, stdin: `${instructions ? instructions + '\n\n' : ''}${prompt}`, parse: parseOpencode };
  }
  throw new Error(`adapter tidak didukung Hub: ${type}`);
}

export function parseClaude(out) {
  let result = null; const texts = [];
  for (const raw of out.split(/\r?\n/)) {
    const e = raw.trim() && jline(raw.trim()); if (!e) continue;
    if (e.type === 'assistant') for (const b of e.message?.content ?? []) if (b?.type === 'text' && b.text) texts.push(b.text);
    if (e.type === 'result') result = e;
  }
  const summary = String(result?.result ?? texts.join('\n\n')).trim();
  const isError = !!result && (result.is_error === true || /^error/i.test(String(result.subtype ?? '')));
  return { summary, isError, error: isError ? summary || String(result?.subtype ?? 'error') : null, costUsd: typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null, usage: result?.usage ?? null, noResult: !result };
}
export function parseCodex(out) {
  let msg = null, err = null;
  for (const raw of out.split(/\r?\n/)) {
    const e = raw.trim() && jline(raw.trim()); if (!e) continue;
    if (e.type === 'item.completed' && e.item?.type === 'agent_message' && e.item.text) msg = e.item.text;
    if (e.type === 'error' && e.message) err = e.message;
    if (e.type === 'turn.failed' && e.error?.message) err = e.error.message;
  }
  return { summary: String(msg ?? '').trim(), isError: !msg && !!err, error: !msg ? err : null, costUsd: null, usage: null, noResult: !msg && !err };
}
export function parseOpencode(out) {
  const texts = []; let err = null;
  let inputTokens = 0; let outputTokens = 0; let cachedInputTokens = 0; let costUsd = 0; let usageSeen = false;
  for (const raw of out.split(/\r?\n/)) {
    const e = raw.trim() && jline(raw.trim()); if (!e) continue;
    if (e.type === 'text' && (e.part?.text || e.text)) texts.push(e.part?.text ?? e.text);
    if (e.type === 'error') err = e.error?.data?.message ?? e.error?.message ?? JSON.stringify(e.error ?? e).slice(0, 300);
    if (e.type === 'step_finish' && e.part?.tokens) {
      const t = e.part.tokens;
      inputTokens += asNum(t.input, 0); outputTokens += asNum(t.output, 0);
      cachedInputTokens += asNum(t.cache?.read, 0);
      costUsd += asNum(e.part.cost, 0); usageSeen = true;
    }
  }
  return {
    summary: texts.join('\n').trim(), isError: !texts.length && !!err, error: !texts.length ? err : null,
    costUsd: usageSeen ? costUsd : null,
    usage: usageSeen ? { inputTokens, outputTokens, cachedInputTokens, costUsd, costStatus: 'reported' } : null,
    noResult: !texts.length && !err,
  };
}

// Nilai env agen yang tersamar (***REDACTED*** dari impor Paperclip) diambil dari .env repo. Kunci Gemini Mega Class terpisah dari EdukasiAI/Marketing.
let dotenv = null;
function loadDotenv() {
  if (dotenv) return dotenv;
  dotenv = {};
  try {
    const text = fs.readFileSync(path.resolve(import.meta.dirname, '../../.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) dotenv[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* tanpa .env */ }
  return dotenv;
}
export function resolveSecret(key, companyName = '') {
  const e = loadDotenv();
  if (key === 'GOOGLE_GENERATIVE_AI_API_KEY' || key === 'GEMINI_API_KEY') return (/^mega class digital$/i.test(companyName) ? e.MEGA_GEMINI_API_KEY : null) || e.GEMINI_API_KEY || null;
  if (key === 'GEMINI_CLI_TRUST_WORKSPACE') return 'true';
  if (key === 'ACPX_GEMINI_ACP_STARTUP_TIMEOUT_MS') return '120000';
  return e[key] ?? process.env[key] ?? null;
}

const killTree = (pid) => {
  if (!pid) return;
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }); else process.kill(-pid, 'SIGKILL'); } catch { /* sudah mati */ }
};

export function createRunner({ store, dataDir, log = () => {}, minFreeMB = Number(process.env.AAO_HUB_MIN_FREE_MB || 650), extraMinFreeMB = Number(process.env.AAO_HUB_EXTRA_MIN_FREE_MB || 700), maxConcurrent = Number(process.env.AAO_HUB_MAX_CONCURRENT || 2), freeMB = () => os.freemem() / 1048576, now = () => new Date(), spawnImpl = spawn, apiUrl = 'http://127.0.0.1:3177', env: baseEnv = process.env } = {}) {
  const queue = []; const active = new Map(); // runId -> { child, timer, cancelled }
  let ticking = false; let stopped = false;
  const iso = () => now().toISOString();
  const logFile = (run) => path.join(dataDir, 'logs', run.companyId, run.agentId, `${run.id}.ndjson`);

  function patchIssue(id, patch) { const i = store.get('issue', id); if (!i) return null; const n = { ...i, ...patch, updatedAt: iso() }; store.put('issue', n); return n; }
  function patchAgent(id, patch) { const a = store.get('agent', id); if (!a) return null; const n = { ...a, ...patch, updatedAt: iso() }; store.put('agent', n); return n; }
  function addComment(issue, agent, body) {
    const c = { id: uuid(), companyId: issue.companyId, issueId: issue.id, authorAgentId: agent.id, authorUserId: null, body, createdByRunId: null, createdAt: iso(), updatedAt: iso() };
    store.put('comment', c, issue.id); patchIssue(issue.id, { lastActivityAt: iso() }); return c;
  }

  /** Antrekan satu run untuk agen. Mengembalikan dokumen run. */
  function wake(agentId, { issueId = null, reason = 'issue_assigned', source = 'assignment' } = {}) {
    const agent = store.get('agent', agentId); if (!agent) throw new Error('agen tidak ada');
    if (issueId && queue.some((q) => q.issueId === issueId) || [...active.values()].some((a) => a.issueId === issueId)) return null; // satu run per issue
    const run = store.put('run', {
      id: uuid(), companyId: agent.companyId, agentId, invocationSource: source, triggerDetail: 'system', status: 'queued', startedAt: null, finishedAt: null, error: null, errorCode: null, exitCode: null, signal: null,
      usageJson: null, resultJson: null, processPid: null, lastOutputAt: null, lastOutputSeq: 0, lastOutputBytes: null, logStore: 'local_file', logRef: null, contextSnapshot: { issueId, taskId: issueId, wakeReason: reason }, createdAt: iso(), updatedAt: iso(),
    });
    queue.push({ runId: run.id, issueId });
    setImmediate(tick);
    return run;
  }

  async function tick() {
    if (ticking || stopped) return; ticking = true;
    try {
      while (!stopped && active.size < maxConcurrent && queue.length) {
        const need = active.size === 0 ? minFreeMB : extraMinFreeMB; // run pertama butuh minFreeMB; run tambahan (paralel lintas divisi) butuh lebih banyak RAM bebas
        if (freeMB() < need && !globalThis.__hubForce) { await new Promise((r) => setTimeout(r, 1000)); if (freeMB() < need) { schedule(15_000); break; } }
        const next = queue.shift(); startRun(next.runId);
      }
    } finally { ticking = false; }
  }
  let sched = null; const schedule = (ms) => { if (sched) return; sched = setTimeout(() => { sched = null; tick(); }, ms); sched.unref?.(); };

  function finish(run, patch, issueId, agentPatch = {}) {
    const cur = store.get('run', run.id); if (!cur) return;
    store.put('run', { ...cur, ...patch, finishedAt: iso(), updatedAt: iso(), processPid: null });
    active.delete(run.id);
    patchAgent(run.agentId, { lastHeartbeatAt: iso(), ...agentPatch });
    const iss = issueId && store.get('issue', issueId);
    if (iss && iss.executionRunId === run.id) patchIssue(issueId, { executionRunId: null, checkoutRunId: null, executionLockedAt: null });
    setImmediate(tick);
  }

  function startRun(runId) {
    const run = store.get('run', runId); if (!run || run.status !== 'queued') return;
    const agent = store.get('agent', run.agentId); const issueId = run.contextSnapshot?.issueId; const issue = issueId ? store.get('issue', issueId) : null;
    if (!agent || agent.status === 'paused') { store.put('run', { ...run, status: 'cancelled', error: 'agen dijeda atau tidak ada', errorCode: 'agent_paused', finishedAt: iso(), updatedAt: iso() }); return; }
    if (issue && ['done', 'cancelled'].includes(issue.status)) { store.put('run', { ...run, status: 'cancelled', error: 'issue sudah selesai', errorCode: 'issue_closed', finishedAt: iso(), updatedAt: iso() }); return; }
    const cfg = agent.adapterConfig ?? {};
    let instructions = ''; try { if (cfg.instructionsFilePath) instructions = fs.readFileSync(cfg.instructionsFilePath, 'utf8'); } catch { /* tanpa instruksi */ }
    const comments = issue ? store.byRef('comment', issue.id).slice(-8) : [];
    let strategy = ''; // update strategi dari rapat insight mingguan (kedaluwarsa sendiri)
    try { strategy = directiveBlock(JSON.parse(fs.readFileSync(DIRECTIVES_FILE, 'utf8')), store.get('company', agent.companyId)?.name, now().getTime()); } catch { /* belum ada rapat */ }
    const prompt = issue
      ? `Tugas ${issue.identifier ?? ''}: ${issue.title}\n\n${issue.description ?? ''}${comments.length ? '\n\nKomentar sebelumnya:\n' + comments.map((c) => `- ${String(c.body).slice(0, 1500)}`).join('\n') : ''}\n\nBalas dengan hasil akhir; hasil akhir Anda dicatat sebagai komentar pada tugas ini.${strategy}`
      : 'Periksa pekerjaan yang menunggu dan laporkan ringkas.';
    let inv; try { inv = buildInvocation(agent, { prompt, instructions }); } catch (e) { return finish(run, { status: 'failed', error: e.message, errorCode: 'adapter_unsupported' }, issueId, { status: 'error', errorReason: e.message }); }
    const env = { ...baseEnv, PAPERCLIP_API_URL: apiUrl, PAPERCLIP_RUN_ID: run.id, PAPERCLIP_TASK_ID: issueId ?? '', PAPERCLIP_AGENT_ID: agent.id, PAPERCLIP_COMPANY_ID: agent.companyId };
    if (agent.adapterType === 'opencode_local') {
      // OpenCode runs from workspace/agent, outside the Git root on some installed layouts. Supply
      // a process-local override so OpenRouter's output/input limits apply to every agent run.
      // Keep any caller-supplied inline settings, but make these caps authoritative for these IDs.
      let inherited = {};
      try { inherited = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? '{}'); } catch { /* project-specific JSON is applied from opencode.jsonc */ }
      const openrouter = {
        ...(inherited.providers?.openrouter ?? {}),
        models: {
          ...(inherited.providers?.openrouter?.models ?? {}),
          'aao-haiku-5.5': {
            modelID: 'anthropic/claude-haiku-5.5',
            ...(inherited.providers?.openrouter?.models?.['aao-haiku-5.5'] ?? {}),
            limit: { context: 65536, output: 8192 }, body: { ...(inherited.providers?.openrouter?.models?.['aao-haiku-5.5']?.body ?? {}), max_tokens: 8192 },
          },
          'aao-deepseek-v4.1-flash': {
            modelID: 'deepseek/deepseek-v4.1-flash',
            ...(inherited.providers?.openrouter?.models?.['aao-deepseek-v4.1-flash'] ?? {}),
            limit: { context: 65536, output: 8192 }, body: { ...(inherited.providers?.openrouter?.models?.['aao-deepseek-v4.1-flash']?.body ?? {}), max_tokens: 8192 },
          },
        },
      };
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...inherited, providers: { ...(inherited.providers ?? {}), openrouter } });
    }
    for (const [k, v] of Object.entries(cfg.env ?? {})) { const val = typeof v === 'object' && v ? v.value : v; if (val !== undefined && val !== REDACTED) env[k] = String(val); else { const r = resolveSecret(k, store.get('company', agent.companyId)?.name); if (r != null) env[k] = r; } } // nilai tersamar dari impor Paperclip: ambil dari .env repo
    const cwd = cfg.cwd && fs.existsSync(cfg.cwd) ? cfg.cwd : process.cwd();
    const lf = logFile(run); fs.mkdirSync(path.dirname(lf), { recursive: true });
    store.put('run', { ...run, status: 'running', startedAt: iso(), updatedAt: iso(), logRef: path.relative(path.join(dataDir, 'logs'), lf) });
    patchAgent(agent.id, { status: 'running', pausedAt: null });
    if (issue) patchIssue(issue.id, { status: ['todo', 'backlog', 'blocked'].includes(issue.status) ? 'in_progress' : issue.status, executionRunId: run.id, checkoutRunId: run.id, startedAt: issue.startedAt ?? iso(), executionLockedAt: iso() });
    let out = ''; let err = ''; let seq = 0; const slot = { child: null, timer: null, cancelled: false, issueId, timedOut: false };
    active.set(run.id, slot);
    let child;
    // Node 24 menolak spawn langsung .cmd/.bat di Windows (EINVAL): lewat shell dengan kutip bila perlu.
    const viaShell = process.platform === 'win32' && !/\.exe$/i.test(inv.cmd); // nama tanpa ekstensi atau .cmd/.bat (shim npm) butuh shell/PATHEXT
    const q = (s) => (/[\s"&|<>^]/.test(s) ? `"${String(s).replace(/"/g, '\\"')}"` : s);
    try { child = viaShell ? spawnImpl(q(inv.cmd), inv.args.map(q), { cwd, env, windowsHide: true, shell: true, stdio: ['pipe', 'pipe', 'pipe'] }) : spawnImpl(inv.cmd, inv.args, { cwd, env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return finish(run, { status: 'failed', error: String(e.message), errorCode: 'spawn_failed' }, issueId, { status: 'error', errorReason: String(e.message) }); }
    slot.child = child;
    const upd = () => { const c = store.get('run', run.id); if (c && c.status === 'running') store.put('run', { ...c, processPid: child.pid ?? null, lastOutputAt: iso(), lastOutputSeq: seq, lastOutputBytes: out.length, updatedAt: iso() }); };
    child.stdout?.on('data', (d) => { const s = d.toString(); out += s; seq++; fs.appendFile(lf, s, () => {}); if (seq % 10 === 1) upd(); });
    child.stderr?.on('data', (d) => { const s = d.toString(); err += s; fs.appendFile(lf, JSON.stringify({ stream: 'stderr', text: s.slice(0, 2000) }) + '\n', () => {}); });
    child.on('error', (e) => { err += String(e.message); });
    try { child.stdin.on('error', () => {}); child.stdin.end(inv.stdin ?? ''); } catch { /* proses sudah berhenti */ }
    const timeoutMs = asNum(cfg.timeoutSec, 1500) * 1000;
    slot.timer = setTimeout(() => { slot.timedOut = true; killTree(child.pid); try { child.kill?.(); } catch {} }, timeoutMs); slot.timer.unref?.();
    child.on('close', (code, signal) => {
      clearTimeout(slot.timer);
      const parsed = inv.parse(out);
      const usageJson = parsed.usage ? { ...parsed.usage, model: cfg.model ?? null, provider: agent.adapterType } : null;
      const base = { exitCode: code, signal, usageJson, resultJson: { summary: parsed.summary || null, stopReason: slot.cancelled ? 'cancelled' : slot.timedOut ? 'timeout' : 'completed', timeoutSec: timeoutMs / 1000 }, stdoutExcerpt: out.slice(-1500) || null, stderrExcerpt: err.slice(-1500) || null };
      const cur = store.get('issue', issueId ?? '');
      if (slot.cancelled) return finish(run, { ...base, status: 'cancelled', error: 'Cancelled by control plane', errorCode: 'cancelled' }, issueId, { status: 'idle' });
      if (slot.timedOut) return finish(run, { ...base, status: 'timed_out', error: `Adapter execution timeout (${timeoutMs / 1000}s)`, errorCode: 'timeout' }, issueId, { status: 'error', errorReason: 'timeout' });
      const failed = code !== 0 || parsed.isError || (parsed.noResult && !parsed.summary);
      if (failed) {
        const msg = (parsed.error || err.trim().split('\n').slice(-6).join(' ') || `exit ${code}`).slice(0, 600);
        if (cur) { patchIssue(cur.id, { status: cur.status === 'in_progress' ? 'blocked' : cur.status }); addComment(cur, agent, `Run gagal: ${msg}`); }
        return finish(run, { ...base, status: 'failed', error: msg, errorCode: 'adapter_failed' }, issueId, { status: 'error', errorReason: msg.slice(0, 200) });
      }
      if (cur) {
        addComment(cur, agent, parsed.summary);
        const after = store.get('issue', cur.id); // status bisa sudah diubah agen lewat alat (in_review, dll): hormati
        if (after.status === 'in_progress') patchIssue(cur.id, { status: 'done', completedAt: iso() });
      }
      finish(run, { ...base, status: 'succeeded' }, issueId, { status: 'idle', errorReason: null });
    });
    log(`run ${run.id.slice(0, 8)} ${agent.name} (${agent.adapterType}) mulai pid=${child.pid}`);
  }

  function cancel(runId, reason = 'Cancelled by control plane') {
    const qi = queue.findIndex((q) => q.runId === runId);
    if (qi >= 0) { queue.splice(qi, 1); const r = store.get('run', runId); store.put('run', { ...r, status: 'cancelled', error: reason, errorCode: 'cancelled', finishedAt: iso(), updatedAt: iso() }); return store.get('run', runId); }
    const a = active.get(runId);
    if (a) { a.cancelled = true; killTree(a.child?.pid); try { a.child?.kill?.(); } catch {} return store.get('run', runId); }
    return store.get('run', runId);
  }
  /** Pulihkan run yang tertinggal 'running'/'queued' dari proses Hub sebelumnya (Hub mati): tandai gagal agar orkestrator tidak menunggu selamanya. */
  function recover() {
    for (const type of ['run']) for (const r of store.list(type)) if (['running', 'queued'].includes(r.status) && !active.has(r.id)) {
      store.put('run', { ...r, status: 'failed', error: 'Hub dimulai ulang saat run berjalan', errorCode: 'process_lost', finishedAt: iso(), updatedAt: iso() });
      const a = store.get('agent', r.agentId); if (a && a.status === 'running') patchAgent(a.id, { status: 'idle' });
      if (r.processPid) killTree(r.processPid); // sisa proses dari Hub lama
    }
  }
  const stop = () => { stopped = true; for (const [id] of active) cancel(id); };
  return { wake, cancel, recover, stop, tick, state: () => ({ queued: queue.length, active: active.size }) };
}
