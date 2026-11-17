// AAO Hub: pengganti ringan Paperclip untuk repo ini. Mendengar di 127.0.0.1:3177 dan menjawab subset API Paperclip yang dipakai
// orkestrator, Office View, bridge, failover, skrip, dan agen. Bentuk JSON sama dengan Paperclip (dari snapshot), jadi pemanggil tidak berubah.
// Pakai: node scripts/hub/server.mjs [--data workspace/hub] [--port 3177] [--import workspace/migration/snapshot]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { openStore, importSnapshot, uuid } from './store.mjs';
import { createRunner } from './runner.mjs';
import { loadPluginTools } from './plugin-shim.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const iso = () => new Date().toISOString();

export async function createHub({ dataDir = path.join(REPO, 'workspace/hub'), port = 3177, host = '127.0.0.1', runnerOpts = {}, log = (m) => console.log(`${iso()} ${m}`) } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const store = openStore(path.join(dataDir, 'hub.sqlite'));
  const startedAt = iso();
  const runner = createRunner({ store, dataDir, log, apiUrl: `http://${host}:${port}/api`, ...runnerOpts });
  const plugin = await loadPluginTools(store, { log, onIssueChange: () => {} });
  runner.recover();

  const send = (res, code, data) => { const b = Buffer.from(JSON.stringify(data)); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': b.length, 'cache-control': 'no-store' }); res.end(b); };
  const readBody = (req) => new Promise((resolve, reject) => { const ch = []; req.on('data', (d) => ch.push(d)); req.on('end', () => { try { const t = Buffer.concat(ch).toString('utf8'); resolve(t ? JSON.parse(t) : {}); } catch (e) { reject(e); } }); req.on('error', reject); });
  const notFound = (res, what = 'tidak ditemukan') => send(res, 404, { error: what });

  const withAgentView = (a) => a && { ...a, adapterConfig: a.adapterConfig ? { ...a.adapterConfig, env: a.adapterConfig.env ? Object.fromEntries(Object.keys(a.adapterConfig.env).map((k) => [k, '***REDACTED***'])) : a.adapterConfig.env } : a.adapterConfig };

  function createIssue(companyId, body) {
    const c = store.get('company', companyId); if (!c) return null;
    const n = (c.issueCounter ?? 0) + 1; store.put('company', { ...c, issueCounter: n, updatedAt: iso() });
    const issue = {
      id: uuid(), companyId, projectId: body.projectId ?? null, projectWorkspaceId: null, goalId: null, parentId: body.parentId ?? null,
      title: body.title ?? '(tanpa judul)', description: body.description ?? null, status: body.status ?? 'backlog', statusVersion: 1, workMode: 'standard',
      priority: body.priority ?? 'medium', assigneeAgentId: body.assigneeAgentId ?? null, assigneeUserId: body.assigneeUserId ?? null,
      checkoutRunId: null, executionRunId: null, executionLockedAt: null, createdByAgentId: null, createdByUserId: 'local-board',
      issueNumber: n, identifier: `${c.issuePrefix}-${n}`, requestDepth: 0, billingCode: null, startedAt: null, completedAt: null, cancelledAt: null, hiddenAt: null,
      createdAt: iso(), updatedAt: iso(), lastActivityAt: iso(), labels: [], labelIds: [],
    };
    store.put('issue', issue);
    if (issue.assigneeAgentId && ['todo', 'in_progress'].includes(issue.status)) wakeFor(issue);
    return issue;
  }
  function wakeFor(issue) {
    const a = store.get('agent', issue.assigneeAgentId); if (!a || a.status === 'paused') return null;
    try { return runner.wake(a.id, { issueId: issue.id, reason: 'issue_assigned', source: 'assignment' }); } catch (e) { log('wake gagal: ' + e.message); return null; }
  }
  function patchIssue(id, body) {
    const cur = store.get('issue', id); if (!cur) return null;
    const next = { ...cur }; for (const k of ['title', 'description', 'priority', 'assigneeAgentId', 'assigneeUserId', 'projectId', 'status']) if (k in body) next[k] = body[k];
    next.updatedAt = iso(); next.lastActivityAt = iso();
    if (body.status && body.status !== cur.status) {
      next.statusVersion = (cur.statusVersion ?? 0) + 1;
      if (body.status === 'in_progress') next.startedAt = cur.startedAt ?? iso();
      if (body.status === 'done') next.completedAt = iso();
      if (body.status === 'cancelled') { next.cancelledAt = iso(); if (cur.executionRunId) runner.cancel(cur.executionRunId); }
    }
    store.put('issue', next);
    if (body.comment) addComment(next, { authorUserId: 'local-board', body: body.comment });
    const reassigned = body.assigneeAgentId && body.assigneeAgentId !== cur.assigneeAgentId;
    if (['todo', 'in_progress'].includes(next.status) && next.assigneeAgentId && (reassigned || cur.status !== next.status)) wakeFor(next);
    return next;
  }
  function addComment(issue, { body, authorAgentId = null, authorUserId = 'local-board' }) {
    const c = { id: uuid(), companyId: issue.companyId, issueId: issue.id, authorAgentId, authorUserId: authorAgentId ? null : authorUserId, body, createdByRunId: null, createdAt: iso(), updatedAt: iso() };
    store.put('comment', c, issue.id); store.put('issue', { ...store.get('issue', issue.id), lastActivityAt: iso(), updatedAt: iso() }); return c;
  }
  const filterIssues = (company, q) => {
    let l = store.list('issue', company, q.get('updatedSince') || null);
    const st = q.get('status'); if (st) { const set = new Set(st.split(',')); l = l.filter((i) => set.has(i.status)); }
    const as = q.get('assigneeAgentId'); if (as) l = l.filter((i) => i.assigneeAgentId === as);
    const lim = Number(q.get('limit')); return lim > 0 ? l.slice(0, lim) : l;
  };
  const costsSummary = (company) => { const c = store.get('company', company); return { companyId: company, spendCents: c?.spentMonthlyCents ?? 0, budgetCents: c?.budgetMonthlyCents ?? 0, utilizationPercent: 0 }; };

  async function route(req, res) {
    const url = new URL(req.url, 'http://x'); const p = url.pathname.replace(/^\/api/, '') || '/'; const q = url.searchParams; const m = req.method;
    let mt;
    if (p === '/health') return send(res, 200, { status: 'ok', version: 'aao-hub-1', bootstrapStatus: 'ready', startedAt, uptimeSec: Math.round(process.uptime()), rssMB: Math.round(process.memoryUsage().rss / 1048576), ...runner.state() });
    if (p === '/companies' && m === 'GET') return send(res, 200, store.list('company'));
    if ((mt = p.match(/^\/companies\/([^/]+)$/)) && m === 'GET') return send(res, 200, store.get('company', mt[1]) ?? null) ?? undefined;
    if ((mt = p.match(/^\/companies\/([^/]+)$/)) && m === 'PATCH') { const c = store.get('company', mt[1]); if (!c) return notFound(res, 'company tidak ada'); const b = await readBody(req); const n = { ...c, ...b, id: c.id, updatedAt: iso() }; store.put('company', n); return send(res, 200, n); }
    if ((mt = p.match(/^\/companies\/([^/]+)\/agents$/)) && m === 'POST') {
      const c = store.get('company', mt[1]); if (!c) return notFound(res, 'company tidak ada'); const b = await readBody(req);
      const a = { id: uuid(), companyId: c.id, name: b.name, role: b.role ?? 'general', title: b.title ?? null, icon: b.icon ?? null, status: 'idle', reportsTo: b.reportsTo ?? null, capabilities: b.capabilities ?? null, adapterType: b.adapterType ?? 'claude_local', adapterConfig: b.adapterConfig ?? {}, runtimeConfig: b.runtimeConfig ?? {}, budgetMonthlyCents: b.budgetMonthlyCents ?? 0, spentMonthlyCents: 0, permissions: b.permissions ?? {}, metadata: b.metadata ?? null, createdAt: iso(), updatedAt: iso(), urlKey: String(b.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-') };
      store.put('agent', a); return send(res, 201, withAgentView(a));
    }
    if ((mt = p.match(/^\/companies\/([^/]+)\/(agents|projects|routines|approvals)$/)) && m === 'GET') {
      const t = { agents: 'agent', projects: 'project', routines: 'routine', approvals: 'approval' }[mt[2]];
      const l = store.list(t, mt[1]); return send(res, 200, t === 'agent' ? l.map(withAgentView) : l);
    }
    if ((mt = p.match(/^\/companies\/([^/]+)\/issues$/))) {
      if (m === 'GET') return send(res, 200, filterIssues(mt[1], q));
      if (m === 'POST') { const i = createIssue(mt[1], await readBody(req)); return i ? send(res, 201, i) : notFound(res, 'company tidak ada'); }
    }
    if ((mt = p.match(/^\/companies\/([^/]+)\/heartbeat-runs$/)) && m === 'GET') {
      let l = store.list('run', mt[1]); const ag = q.get('agentId'); if (ag) l = l.filter((r) => r.agentId === ag); const lim = Number(q.get('limit')); return send(res, 200, lim > 0 ? l.slice(0, lim) : l);
    }
    if ((mt = p.match(/^\/companies\/([^/]+)\/costs\/(summary|by-agent)$/)) && m === 'GET') return send(res, 200, mt[2] === 'summary' ? costsSummary(mt[1]) : store.list('agent', mt[1]).map((a) => ({ agentId: a.id, agentName: a.name, costCents: 0, inputTokens: 0, outputTokens: 0 })));
    if ((mt = p.match(/^\/agents\/([^/]+)$/))) {
      const a = store.get('agent', mt[1]); if (!a) return notFound(res, 'agen tidak ada');
      if (m === 'GET') return send(res, 200, withAgentView(a));
      if (m === 'PATCH') { const b = await readBody(req); const n = { ...a, updatedAt: iso() }; for (const k of ['name', 'title', 'status', 'capabilities', 'budgetMonthlyCents', 'metadata', 'reportsTo', 'role', 'adapterType']) if (k in b) n[k] = b[k]; if (b.adapterConfig) n.adapterConfig = { ...a.adapterConfig, ...b.adapterConfig }; if (b.runtimeConfig) n.runtimeConfig = { ...a.runtimeConfig, ...b.runtimeConfig }; store.put('agent', n); return send(res, 200, withAgentView(n)); }
    }
    if ((mt = p.match(/^\/agents\/([^/]+)\/(configuration|instructions-bundle)$/)) && m === 'GET') {
      const a = store.get('agent', mt[1]); if (!a) return notFound(res, 'agen tidak ada');
      if (mt[2] === 'configuration') return send(res, 200, { adapterType: a.adapterType, adapterConfig: withAgentView(a).adapterConfig, runtimeConfig: a.runtimeConfig });
      const root = a.adapterConfig?.instructionsRootPath; const files = [];
      try { if (root) for (const f of fs.readdirSync(root, { withFileTypes: true })) if (f.isFile()) files.push({ path: f.name, size: fs.statSync(path.join(root, f.name)).size }); } catch { /* tanpa bundel */ }
      return send(res, 200, { mode: 'managed', rootPath: root ?? null, entryFile: a.adapterConfig?.instructionsEntryFile ?? 'AGENTS.md', files });
    }
    if ((mt = p.match(/^\/agents\/([^/]+)\/(resume|pause|reset-session|wakeup|runtime-state(?:\/reset-session)?)$/))) {
      const a = store.get('agent', mt[1]); if (!a) return notFound(res, 'agen tidak ada');
      if (mt[2] === 'resume') { const n = { ...a, status: 'idle', pauseReason: null, pausedAt: null, errorReason: null, updatedAt: iso() }; store.put('agent', n); return send(res, 200, withAgentView(n)); }
      if (mt[2] === 'pause') { const n = { ...a, status: 'paused', pausedAt: iso(), updatedAt: iso() }; store.put('agent', n); return send(res, 200, withAgentView(n)); }
      if (mt[2].endsWith('reset-session')) return send(res, 200, { ok: true });
      if (mt[2] === 'runtime-state') return send(res, 200, { agentId: a.id, status: a.status });
      if (mt[2] === 'wakeup' && m === 'POST') { const b = await readBody(req).catch(() => ({})); const r = runner.wake(a.id, { issueId: b.issueId ?? b.payload?.issueId ?? null, reason: b.reason ?? 'wakeup', source: b.source ?? 'on_demand' }); return send(res, 202, r ?? { status: 'skipped' }); }
    }
    if ((mt = p.match(/^\/issues\/([^/]+)$/))) {
      const i = store.get('issue', mt[1]); if (!i) return notFound(res, 'issue tidak ada');
      if (m === 'GET') return send(res, 200, i);
      if (m === 'PATCH') return send(res, 200, patchIssue(mt[1], await readBody(req)));
      if (m === 'DELETE') { store.del('issue', mt[1]); return send(res, 200, { ok: true }); }
    }
    if ((mt = p.match(/^\/issues\/([^/]+)\/comments$/))) {
      const i = store.get('issue', mt[1]); if (!i) return notFound(res, 'issue tidak ada');
      if (m === 'GET') return send(res, 200, store.byRef('comment', i.id));
      if (m === 'POST') { const b = await readBody(req); return send(res, 201, addComment(i, { body: String(b.body ?? ''), authorAgentId: b.authorAgentId ?? null })); }
    }
    if ((mt = p.match(/^\/issues\/([^/]+)\/documents(?:\/([^/]+))?$/))) {
      const i = store.get('issue', mt[1]); if (!i) return notFound(res, 'issue tidak ada');
      const strip = ({ body, ...d }) => d;
      if (!mt[2] && m === 'GET') return send(res, 200, store.byRef('doc2', i.id).map(strip));
      if (mt[2] && m === 'GET') { const d = store.get('doc2', `${i.id}:${mt[2]}`); return d ? send(res, 200, d) : notFound(res, 'dokumen tidak ada'); }
      if (mt[2] && (m === 'PUT' || m === 'POST')) {
        const b = await readBody(req); const cur = store.get('doc2', `${i.id}:${mt[2]}`);
        if (cur && b.baseRevisionId && cur.latestRevisionId !== b.baseRevisionId) return send(res, 409, { error: 'baseRevisionId usang' });
        const d = { id: `${i.id}:${mt[2]}`, issueId: i.id, companyId: i.companyId, key: mt[2], title: b.title ?? cur?.title ?? mt[2], format: b.format ?? 'markdown', body: String(b.body ?? ''), latestRevisionId: uuid(), latestRevisionNumber: (cur?.latestRevisionNumber ?? 0) + 1, createdAt: cur?.createdAt ?? iso(), updatedAt: iso() };
        store.put('doc2', d, i.id); return send(res, 200, d);
      }
    }
    if ((mt = p.match(/^\/heartbeat-runs\/([^/]+)(?:\/(log|cancel))?$/))) {
      const r = store.get('run', mt[1]); if (!r) return notFound(res, 'run tidak ada');
      if (!mt[2] && m === 'GET') return send(res, 200, r);
      if (mt[2] === 'cancel' && m === 'POST') return send(res, 200, runner.cancel(r.id));
      if (mt[2] === 'log' && m === 'GET') {
        const f = r.logRef ? path.join(dataDir, 'logs', r.logRef) : null; let content = ''; try { if (f && fs.existsSync(f)) { const buf = fs.readFileSync(f, 'utf8'); content = buf.slice(-Number(q.get('limitBytes') || 200_000)); } } catch { /* tanpa log */ }
        return send(res, 200, { runId: r.id, store: 'local_file', content, nextOffset: content.length });
      }
    }
    if (p === '/plugins' && m === 'GET') return send(res, 200, [{ id: 'aao-approval-gate-hub', pluginKey: 'aao-approval-gate', packageName: 'aao-approval-gate', version: 'hub', apiVersion: 1, status: 'ready', manifestJson: { id: 'aao-approval-gate', tools: plugin.tools } }]);
    if (p === '/plugins/tools' && m === 'GET') return send(res, 200, plugin.tools.map((t) => ({ pluginId: 'aao-approval-gate', ...t, name: `aao-approval-gate:${t.name}` })));
    if (p === '/plugins/tools/execute' && m === 'POST') { const b = await readBody(req); return send(res, 200, await plugin.execute(b.tool, b.parameters, b.runContext)); }
    if (p === '/skills' && m === 'GET') return send(res, 200, []);
    return notFound(res, `rute tidak dikenal: ${m} ${p}`);
  }

  const server = http.createServer((req, res) => { route(req, res).catch((e) => { log(`galat ${req.method} ${req.url}: ${e.message}`); if (!res.headersSent) send(res, 500, { error: String(e.message) }); }); });
  server.headersTimeout = 30_000; server.requestTimeout = 120_000; server.keepAliveTimeout = 5_000;
  const listen = () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolve(server.address().port); }); });
  const close = async () => { runner.stop(); await new Promise((r) => server.close(r)); store.close(); };
  return { store, runner, server, listen, close, createIssue, patchIssue };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const dataDir = path.resolve(arg('data', path.join(REPO, 'workspace/hub'))); const port = Number(arg('port', 3177));
  const hub = await createHub({ dataDir, port });
  const imp = arg('import', null);
  const snapDir = imp ? path.resolve(imp) : path.join(REPO, 'workspace/migration/snapshot');
  if (imp || (hub.store.count('company') === 0 && fs.existsSync(path.join(snapDir, 'companies.json')))) console.log('impor snapshot:', JSON.stringify(importSnapshot(hub.store, snapDir)));
  const bound = await hub.listen();
  console.log(`${iso()} AAO Hub siap di http://127.0.0.1:${bound} (data ${dataDir}, pid ${process.pid})`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await hub.close(); process.exit(0); });
}
