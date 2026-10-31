import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createOwner } from '../apps/office-view/owner.mjs';
import { makeTmp } from './helpers.mjs';

describe('tombol Retry semua konten terblokir (/api/owner/blocked, /retry-blocked)', () => {
  let srv; let port; let root;
  const get = async () => (await fetch(`http://127.0.0.1:${port}/api/owner/blocked`)).json();
  const post = (body, headers = {}) => fetch(`http://127.0.0.1:${port}/api/owner/retry-blocked`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: Buffer.from(JSON.stringify(body)) });
  const wr = (rel, obj) => { const f = path.join(root, ...rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(obj)); };
  const cmds = () => { try { return readdirSync(path.join(root, 'workspace', 'commands')); } catch { return []; } };

  beforeAll(async () => {
    root = makeTmp('aao-retry-');
    srv = http.createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
    const handle = createOwner({ base: 'http://127.0.0.1:1', port, repoRoot: root, envFile: path.join(root, '.env') });
    const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    srv.on('request', async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await handle(req, res, u, json))) json(res, 404, {}); });
    wr(['workspace', 'orchestrator-state.json'], {
      job: { identifier: 'EDU-1', phase: 'running', stageIndex: 2 },
      followers: [],
      history: [
        { identifier: 'EDU-2', phase: 'blocked', stageIndex: 1, endedMs: 5, blockReason: 'lama' },
        { identifier: 'EDU-2', phase: 'blocked', stageIndex: 3, endedMs: 9, blockReason: 'terbaru' },
        { identifier: 'EDU-3', phase: 'blocked', stageIndex: -1, endedMs: 1 }, // tanpa tahap: tidak bisa di-retry
        { identifier: 'EDU-4', phase: 'done', stageIndex: 5 },
        { identifier: 'EDU-1', phase: 'blocked', stageIndex: 2, endedMs: 1 }, // sedang berjalan lagi: jangan ditawarkan
      ],
    });
  });
  afterAll(() => srv?.close());

  it('GET: hanya konten terblokir yang punya tahap, satu entri terbaru per konten, bukan yang sedang berjalan', async () => {
    const d = await get();
    expect(d.blocked.map((b) => b.identifier)).toEqual(['EDU-2']);
    expect(d.blocked[0]).toMatchObject({ stageIndex: 3, reason: 'terbaru', queued: false });
  });
  it('POST: origin asing ditolak dan tidak menulis apa pun', async () => {
    expect((await post({}, { origin: 'http://evil.example' })).status).toBe(403);
    expect(cmds()).toEqual([]);
  });
  it('POST: mengantrekan perintah retry persis seperti CLI, dan klik ganda tidak menggandakan', async () => {
    const r = await (await post({})).json();
    expect(r).toMatchObject({ ok: true, queued: ['EDU-2'] });
    const files = cmds(); expect(files).toHaveLength(1);
    expect(JSON.parse(readFileSync(path.join(root, 'workspace', 'commands', files[0]), 'utf8'))).toMatchObject({ type: 'retry', id: 'EDU-2' });
    expect((await get()).blocked[0].queued).toBe(true);
    const again = await (await post({})).json();
    expect(again.queued).toEqual([]); expect(again.alreadyQueued).toEqual(['EDU-2']);
    expect(cmds()).toHaveLength(1);
  });
  it('POST: identifiers yang bukan terblokir diabaikan', async () => {
    for (const f of cmds()) writeFileSync(path.join(root, 'workspace', 'commands', f), '{}');
    expect((await (await post({ identifiers: ['EDU-99'] })).json()).queued).toEqual([]);
  });
});

describe('tombol Biarkan (/api/owner/leave-blocked): ke antrean approval owner hanya bila paket lengkap', () => {
  let srv; let port; let root;
  const post = (body) => fetch(`http://127.0.0.1:${port}/api/owner/leave-blocked`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) });
  const wr = (rel, obj) => { const f = path.join(root, ...rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  const cmds = () => { try { return readdirSync(path.join(root, 'workspace', 'commands')); } catch { return []; } };

  beforeAll(async () => {
    root = makeTmp('aao-leave-');
    srv = http.createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
    const handle = createOwner({ base: 'http://127.0.0.1:1', port, repoRoot: root, envFile: path.join(root, '.env') });
    const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    srv.on('request', async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await handle(req, res, u, json))) json(res, 404, {}); });
    wr(['workspace', 'orchestrator-state.json'], { job: null, followers: [], history: [
      { identifier: 'EDU-10', phase: 'blocked', stageIndex: 4, endedMs: 1 },   // QA, paket lengkap, QA menolak
      { identifier: 'EDU-11', phase: 'blocked', stageIndex: 4, endedMs: 1 },   // QA tetapi desain hilang
      { identifier: 'EDU-12', phase: 'blocked', stageIndex: 0, endedMs: 1 },   // Researcher: belum ada isi
      { identifier: 'EDU-13', phase: 'blocked', stageIndex: 4, endedMs: 1 },   // QA meloloskan: cukup retry
    ] });
    for (const id of ['EDU-10', 'EDU-11', 'EDU-13']) { wr(['workspace', 'agent', 'runs', id, 'carousel.json'], {}); }
    for (const id of ['EDU-10', 'EDU-13']) { wr(['workspace', 'agent', 'runs', id, 'carousel-design.json'], {}); wr(['workspace', 'agent', 'runs', id, 'render', 'hashes.json'], {}); }
    wr(['workspace', 'agent', 'runs', 'EDU-10', 'qa-result.json'], { passed: false });
    wr(['workspace', 'agent', 'runs', 'EDU-11', 'qa-result.json'], { passed: false });
    wr(['workspace', 'agent', 'runs', 'EDU-13', 'qa-result.json'], { passed: true });
  });
  afterAll(() => srv?.close());

  it('paket lengkap -> perintah accept-owner; yang tidak lengkap ditolak dengan alasan yang jelas', async () => {
    const r = await (await post({})).json();
    expect(r.toApproval).toEqual(['EDU-10']);
    const why = Object.fromEntries(r.notEligible.map((n) => [n.identifier, n.why]));
    expect(why['EDU-11']).toMatch(/carousel-design\.json/);
    expect(why['EDU-12']).toMatch(/sebelum paket lengkap/);
    expect(why['EDU-13']).toMatch(/cukup di-retry/);
    expect(cmds()).toHaveLength(1);
    expect(cmds()[0]).toMatch(/accept-owner-EDU-10\.json$/);
  });
  it('yang sudah antre tidak ditawarkan lagi dan tidak menggandakan perintah', async () => {
    const r = await (await post({})).json();
    expect(r.toApproval).toEqual([]);
    expect(cmds()).toHaveLength(1);
  });
});
