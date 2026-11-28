import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHub } from '../scripts/hub/server.mjs';
import { importSnapshot } from '../scripts/hub/store.mjs';
import { buildInvocation, parseClaude, parseCodex, parseOpencode } from '../scripts/hub/runner.mjs';

const SNAP = path.resolve(import.meta.dirname, '../workspace/migration/snapshot');
const haveSnap = fs.existsSync(path.join(SNAP, 'companies.json'));

function fakeSpawn(behavior) {
  return () => {
    const child = new EventEmitter(); child.pid = 4242; child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
    child.stdin.on('data', () => {});
    setImmediate(() => behavior(child));
    return child;
  };
}
const claudeOk = (text) => (c) => { c.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0.01 }) + '\n'); c.emit('close', 0, null); };

async function mkHub(spawnImpl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  const hub = await createHub({ dataDir: dir, port: 0, runnerOpts: { spawnImpl, freeMB: () => 5000 }, log: () => {} });
  const port = await hub.listen();
  const api = async (p, init = {}) => { const r = await fetch(`http://127.0.0.1:${port}/api${p}`, { ...init, headers: { 'content-type': 'application/json' }, body: init.body ? JSON.stringify(init.body) : undefined }); return { status: r.status, data: await r.json() }; };
  return { hub, api, dir, close: async () => { await hub.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout menunggu kondisi'); };

test('parser claude/codex', () => {
  assert.equal(parseClaude(JSON.stringify({ type: 'result', result: 'halo', is_error: false })).summary, 'halo');
  assert.equal(parseClaude(JSON.stringify({ type: 'result', result: 'You\'ve hit your limit', is_error: true })).isError, true);
  assert.equal(parseCodex(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } })).summary, 'ok');
});

test('parser opencode menghitung token dan biaya dari setiap step', () => {
  const out = [
    { type: 'text', part: { text: 'hasil' } },
    { type: 'step_finish', part: { tokens: { input: 100, output: 12, cache: { read: 20 } }, cost: 0.001 } },
    { type: 'step_finish', part: { tokens: { input: 80, output: 8, cache: { read: 10 } }, cost: 0.0005 } },
  ].map(JSON.stringify).join('\n');
  const parsed = parseOpencode(out);
  assert.equal(parsed.summary, 'hasil');
  assert.deepEqual(parsed.usage, { inputTokens: 180, outputTokens: 20, cachedInputTokens: 30, costUsd: 0.0015, costStatus: 'reported' });
  assert.equal(parsed.costUsd, 0.0015);
});

test('adapter: argumen claude sesuai Paperclip', () => {
  const inv = buildInvocation({ adapterType: 'claude_local', adapterConfig: { model: 'm', maxTurnsPerRun: 7, command: 'c' } }, { prompt: 'p' });
  assert.deepEqual(inv.args.slice(0, 5), ['--print', '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions']);
  assert.ok(inv.args.includes('--max-turns') && inv.args.includes('7'));
  assert.equal(inv.stdin, 'p');
});

test.skipIf(!haveSnap)('impor snapshot lalu baca lewat API (bentuk sama)', async () => {
  const h = await mkHub(fakeSpawn(claudeOk('x')));
  try {
    const st = importSnapshot(h.hub.store, SNAP); assert.ok(st.companies >= 3 && st.agents > 10 && st.issues > 20);
    const { data: cs } = await h.api('/companies'); assert.ok(cs.find((c) => c.name === 'EdukasiAI'));
    const mk = cs.find((c) => /Marketing/.test(c.name));
    const { data: ag } = await h.api(`/companies/${mk.id}/agents`); assert.ok(ag.find((a) => a.name === 'Researcher Artikel'));
    assert.ok(JSON.stringify(ag).includes('REDACTED') || !JSON.stringify(ag).includes('sk-'));
    const { data: is } = await h.api(`/companies/${mk.id}/issues`); assert.ok(Array.isArray(is) && is[0].id && is[0].status);
    const { data: one } = await h.api(`/issues/${is[0].id}`); assert.equal(one.id, is[0].id);
  } finally { await h.close(); }
});

test('issue ditugaskan -> run -> komentar agen -> issue done, agen kembali idle', async () => {
  const h = await mkHub(fakeSpawn(claudeOk('TOPIK: contoh')));
  try {
    h.hub.store.put('company', { id: 'c1', name: 'T', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: 'a1', companyId: 'c1', name: 'R', status: 'idle', adapterType: 'claude_local', adapterConfig: { command: 'x', timeoutSec: 30 }, createdAt: new Date().toISOString() });
    const { data: iss } = await h.api('/companies/c1/issues', { method: 'POST', body: { title: 'uji', description: 'd', assigneeAgentId: 'a1', status: 'todo' } });
    assert.equal(iss.identifier, 'T-1');
    await waitFor(async () => (await h.api(`/issues/${iss.id}`)).data.status === 'done');
    const { data: cm } = await h.api(`/issues/${iss.id}/comments`); assert.equal(cm.at(-1).body, 'TOPIK: contoh'); assert.equal(cm.at(-1).authorAgentId, 'a1');
    const { data: runs } = await h.api('/companies/c1/heartbeat-runs?limit=5'); assert.equal(runs[0].status, 'succeeded');
    assert.equal((await h.api('/agents/a1')).data.status, 'idle');
  } finally { await h.close(); }
});

test('run gagal (limit) -> issue blocked, komentar galat, agen error; errorCode terbaca', async () => {
  const bad = (c) => { c.stdout.write(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your limit" }) + '\n'); c.emit('close', 1, null); };
  const h = await mkHub(fakeSpawn(bad));
  try {
    h.hub.store.put('company', { id: 'c1', name: 'T', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: 'a1', companyId: 'c1', name: 'R', status: 'idle', adapterType: 'claude_local', adapterConfig: { command: 'x' }, createdAt: new Date().toISOString() });
    const { data: iss } = await h.api('/companies/c1/issues', { method: 'POST', body: { title: 'u', assigneeAgentId: 'a1', status: 'todo' } });
    await waitFor(async () => (await h.api(`/issues/${iss.id}`)).data.status === 'blocked');
    const { data: runs } = await h.api('/companies/c1/heartbeat-runs'); assert.equal(runs[0].status, 'failed'); assert.match(runs[0].error, /hit your limit/);
    assert.equal((await h.api('/agents/a1')).data.status, 'error');
    await h.api('/agents/a1/resume', { method: 'POST', body: {} }); assert.equal((await h.api('/agents/a1')).data.status, 'idle');
  } finally { await h.close(); }
});

test('batal: PATCH cancelled membatalkan run aktif dan mematikan proses', async () => {
  let killed = false;
  const hang = (c) => { c.kill = () => { killed = true; c.emit('close', null, 'SIGTERM'); }; };
  const h = await mkHub(fakeSpawn(hang));
  try {
    h.hub.store.put('company', { id: 'c1', name: 'T', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: 'a1', companyId: 'c1', name: 'R', status: 'idle', adapterType: 'claude_local', adapterConfig: { command: 'x' }, createdAt: new Date().toISOString() });
    const { data: iss } = await h.api('/companies/c1/issues', { method: 'POST', body: { title: 'u', assigneeAgentId: 'a1', status: 'todo' } });
    await waitFor(async () => (await h.api('/companies/c1/heartbeat-runs')).data[0]?.status === 'running');
    await h.api(`/issues/${iss.id}`, { method: 'PATCH', body: { status: 'cancelled' } });
    // taskkill pada pid palsu gagal tenang; tutup proses palsu seperti OS yang menutupnya
    const run = (await h.api('/companies/c1/heartbeat-runs')).data[0];
    await waitFor(async () => (await h.api(`/heartbeat-runs/${run.id}`)).data.status === 'cancelled'); assert.ok(killed);
  } finally { await h.close(); }
});

test('plugin: tool post_comment lewat /plugins/tools/execute', async () => {
  const h = await mkHub(fakeSpawn(claudeOk('x')));
  try {
    h.hub.store.put('company', { id: 'c1', name: 'T', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: '11111111-1111-4111-8111-111111111111', companyId: 'c1', name: 'R', status: 'idle', adapterType: 'claude_local', adapterConfig: {}, createdAt: new Date().toISOString() });
    const { data: iss } = await h.api('/companies/c1/issues', { method: 'POST', body: { title: 'u', status: 'todo' } });
    const r = await h.api('/plugins/tools/execute', { method: 'POST', body: { tool: 'aao-approval-gate:post_comment', parameters: { issueId: iss.id, body: 'halo dari alat' }, runContext: { companyId: 'c1', agentId: '11111111-1111-4111-8111-111111111111', runId: 'r' } } });
    assert.equal(r.status, 200); assert.equal(r.data.result.data.ok, true);
    assert.equal((await h.api(`/issues/${iss.id}/comments`)).data.at(-1).body, 'halo dari alat');
    const hello = await h.api('/plugins/tools/execute', { method: 'POST', body: { tool: 'aao-approval-gate:aao_hello', parameters: { message: 'x' }, runContext: {} } });
    assert.equal(hello.data.result.data.echo, 'x');
  } finally { await h.close(); }
});

test('PATCH agen mengganti adapterType dan menggabung adapterConfig (dipakai failover)', async () => {
  const h = await mkHub(fakeSpawn(claudeOk('x')));
  try {
    h.hub.store.put('company', { id: 'c1', name: 'T', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: 'a1', companyId: 'c1', name: 'R', status: 'idle', adapterType: 'codex_local', adapterConfig: { cwd: 'x', model: null }, createdAt: new Date().toISOString() });
    const { data } = await h.api('/agents/a1', { method: 'PATCH', body: { adapterType: 'claude_local', adapterConfig: { model: 'claude-sonnet-5' } } });
    assert.equal(data.adapterType, 'claude_local'); assert.equal(data.adapterConfig.model, 'claude-sonnet-5'); assert.equal(data.adapterConfig.cwd, 'x');
  } finally { await h.close(); }
});

test('run opencode menerima batas OpenRouter dan usage tersimpan per model', async () => {
  let childEnv = null;
  const spawnImpl = (cmd, args, opts) => {
    childEnv = opts.env;
    const child = new EventEmitter(); child.pid = 4242; child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
    child.stdin.on('data', () => {});
    setImmediate(() => {
      child.stdout.write([
        { type: 'text', part: { text: 'ok' } },
        { type: 'step_finish', part: { tokens: { input: 123, output: 7, cache: { read: 40 } }, cost: 0.0004 } },
      ].map(JSON.stringify).join('\n') + '\n');
      child.emit('close', 0, null);
    });
    return child;
  };
  const h = await mkHub(spawnImpl);
  try {
    h.hub.store.put('company', { id: 'c1', name: 'Marketing Mega Class Digital', issuePrefix: 'T', issueCounter: 0, createdAt: new Date().toISOString() });
    h.hub.store.put('agent', { id: 'a1', companyId: 'c1', name: 'Manager', status: 'idle', adapterType: 'opencode_local', adapterConfig: { model: 'openrouter/aao-haiku-5.5' }, createdAt: new Date().toISOString() });
    const { data: issue } = await h.api('/companies/c1/issues', { method: 'POST', body: { title: 'smoke', status: 'todo', assigneeAgentId: 'a1' } });
    const run = await waitFor(async () => (await h.api('/companies/c1/heartbeat-runs')).data.find((r) => r.contextSnapshot?.issueId === issue.id && r.status === 'succeeded'));
    const limits = JSON.parse(childEnv.OPENCODE_CONFIG_CONTENT).providers.openrouter.models['aao-haiku-5.5'];
    assert.equal(limits.limit.output, 8192); assert.equal(limits.body.max_tokens, 8192);
    assert.deepEqual(run.usageJson, { inputTokens: 123, outputTokens: 7, cachedInputTokens: 40, costUsd: 0.0004, costStatus: 'reported', model: 'openrouter/aao-haiku-5.5', provider: 'opencode_local' });
  } finally { await h.close(); }
});
