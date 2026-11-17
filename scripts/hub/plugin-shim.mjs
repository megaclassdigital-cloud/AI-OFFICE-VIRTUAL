// Menjalankan tool plugin aao-approval-gate TANPA Paperclip SDK: modul tool murni (agent-tools.js, tool-roles.js) menerima `ctx`
// buatan kita yang bersandar pada store Hub. Logika tool (gerbang peran, transisi status, hash, QA) tidak disalin, hanya dipakai ulang.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { uuid } from './store.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const PLUGIN_SRC = path.join(REPO, 'plugins/aao-approval-gate/src');
const imp = (f) => import(pathToFileURL(path.join(PLUGIN_SRC, f)).href);

/** ctx kompatibel (bagian yang dipakai plugin). `onIssueChange(issue, before)` dipanggil setelah status berubah lewat tool. */
export function makeCtx(store, { log = () => {}, onIssueChange = () => {} } = {}) {
  const iso = () => new Date().toISOString();
  const key = (o) => (typeof o === 'string' ? o : JSON.stringify(o));
  const docKey = (issueId, k) => `${issueId}:${k}`;
  return {
    logger: { info: (m, d) => log(`[plugin] ${m} ${d ? JSON.stringify(d) : ''}`), error: (m, d) => log(`[plugin:ERR] ${m} ${d ? JSON.stringify(d) : ''}`) },
    config: { get: async () => ({}) },
    events: { on: () => {} }, // pelindung penggunaan (usage guard) tidak aktif di Hub: biaya tercatat 0, batas run dijaga runner (timeout + antrean satu per waktu)
    activity: { log: async (e) => { store.put('activity', { id: uuid(), companyId: e?.companyId ?? null, createdAt: iso(), updatedAt: iso(), entry: e }); } },
    state: {
      get: async (scope) => store.get('state', key(scope))?.value ?? null,
      set: async (scope, value) => { store.put('state', { id: key(scope), value, updatedAt: iso() }); },
    },
    agents: {
      get: async (id) => store.get('agent', id),
      pause: async (id) => { const a = store.get('agent', id); if (a) store.put('agent', { ...a, status: 'paused', pausedAt: iso(), updatedAt: iso() }); return a; },
    },
    issues: {
      get: async (id, companyId) => { const i = store.get('issue', id); return i && (!companyId || i.companyId === companyId) ? i : null; },
      update: async (id, patch) => {
        const i = store.get('issue', id); if (!i) throw new Error('issue tidak ada');
        const n = { ...i, ...patch, updatedAt: iso() };
        if (patch.status && patch.status !== i.status) { n.statusVersion = (i.statusVersion ?? 0) + 1; if (patch.status === 'done') n.completedAt = iso(); if (patch.status === 'cancelled') n.cancelledAt = iso(); }
        store.put('issue', n); onIssueChange(n, i); return n;
      },
      createComment: async (issueId, body, companyId, opts = {}) => {
        const c = { id: uuid(), companyId, issueId, authorAgentId: opts.authorAgentId ?? null, authorUserId: null, body, createdAt: iso(), updatedAt: iso() };
        store.put('comment', c, issueId);
        const i = store.get('issue', issueId); if (i) store.put('issue', { ...i, lastActivityAt: iso(), updatedAt: iso() });
        return c;
      },
      documents: {
        get: async (issueId, k) => store.get('doc2', docKey(issueId, k)),
        upsert: async ({ issueId, key: k, body, companyId, title = null, format = 'markdown', baseRevisionId = null }) => {
          const cur = store.get('doc2', docKey(issueId, k));
          if (cur && baseRevisionId && cur.latestRevisionId !== baseRevisionId) throw new Error('revisi dokumen sudah berubah (baseRevisionId usang)');
          const d = { id: docKey(issueId, k), issueId, companyId, key: k, title: title ?? cur?.title ?? k, format, body, latestRevisionId: uuid(), latestRevisionNumber: (cur?.latestRevisionNumber ?? 0) + 1, createdAt: cur?.createdAt ?? iso(), updatedAt: iso() };
          store.put('doc2', d, issueId); return d;
        },
      },
    },
  };
}

/** @returns {Promise<{execute:(toolRef:string, parameters:object, runContext:object)=>Promise<object>, tools:object[]}>} */
export async function loadPluginTools(store, opts = {}) {
  const at = await imp('agent-tools.js'); const tr = await imp('tool-roles.js'); const rt = await imp('render-tool.js');
  const ctx = makeCtx(store, opts);
  const handlers = at.makeAgentTools(ctx);
  const roleGate = {
    getRoles: () => tr.loadToolRoles(rt.defaultRepoRoot(), { extraFile: process.env.AAO_TOOL_ROLES_FILE }),
    resolveName: async (run) => (await ctx.agents.get(run.agentId))?.name ?? null,
  };
  const wrapped = {};
  for (const [name, def] of Object.entries(at.TOOL_DEFS)) if (handlers[name]) wrapped[name] = tr.gateTool(name, handlers[name], roleGate);
  wrapped.aao_hello = async (p) => { const m = String(p?.message ?? ''); return { content: `aao_hello menerima: ${m}`, data: { ok: true, echo: m, length: m.length, receivedAt: new Date().toISOString(), plugin: 'aao-approval-gate' } }; };
  const tools = [...Object.entries(at.TOOL_DEFS).map(([name, d]) => ({ name, ...d })), { name: 'aao_hello', displayName: 'AAO Hello', parametersSchema: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } } }];
  return {
    tools,
    async execute(toolRef, parameters, runContext) {
      const name = String(toolRef).split(':').pop();
      const h = wrapped[name]; if (!h) return { pluginId: 'aao-approval-gate', toolName: name, result: { error: `tool tidak dikenal: ${name}`, data: { ok: false, error: `tool tidak dikenal: ${name}` } } };
      const result = await h(parameters ?? {}, runContext ?? {});
      return { pluginId: 'aao-approval-gate', toolName: name, result };
    },
  };
}
