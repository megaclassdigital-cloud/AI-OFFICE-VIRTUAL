import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createOwner } from '../apps/office-view/owner.mjs';
import { hashPin, createLimiter, writePinHash } from '../scripts/owner-pin.mjs';
import { readJsonl } from '../scripts/engagement/reply-queue.mjs';
import { makeTmp } from './helpers.mjs';

const PIN = 'rahasia-123';
const ID = 'abcdef0123456789';

describe('keputusan balasan komentar (HTTP)', () => {
  let srv; let port; let root; let eng; let publishCalls; let nowMs;
  const post = (body, headers = {}) => fetch(`http://127.0.0.1:${port}/api/owner/reply-decide`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: Buffer.from(JSON.stringify(body)) });
  const decisions = () => readJsonl(path.join(eng, 'reply-decisions.jsonl'));

  beforeAll(async () => {
    root = makeTmp('aao-reply-'); nowMs = 1_000_000; publishCalls = 0;
    eng = path.join(root, 'workspace', 'agent', 'engagement'); mkdirSync(eng, { recursive: true });
    writeFileSync(path.join(eng, 'reply-drafts.jsonl'), JSON.stringify({ commentId: ID, content: 'EDU-449', platform: 'tiktok', nickname: 'n', kind: 'pertanyaan', comment: 'kok bisa?', draft: 'Bisa dong, emang gitu', tone: 'santai', follow: false, status: 'draf', createdAt: '2026-11-05T09:00:00Z' }) + '\n');
    writePinHash(hashPin(PIN), path.join(root, '.env'));
    srv = http.createServer();
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
    const handle = createOwner({
      base: 'http://127.0.0.1:1', port, repoRoot: root, envFile: path.join(root, '.env'), now: () => nowMs, limiter: createLimiter({ max: 3, windowMs: 60_000, now: () => nowMs }),
      deps: { runPublish: () => { publishCalls++; } },
    });
    const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    srv.on('request', async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await handle(req, res, u, json))) json(res, 404, {}); });
  });
  afterAll(() => srv?.close());

  it('PIN salah, id rusak, dan origin asing ditolak tanpa menulis keputusan', async () => {
    expect((await post({ commentId: ID, action: 'skip', pin: 'salah-000' })).status).toBe(403);
    expect((await post({ commentId: 'zz', action: 'skip', pin: PIN })).status).toBe(400);
    expect((await post({ commentId: ID, action: 'skip', pin: PIN }, { origin: 'http://evil.example' })).status).toBe(403);
    expect(decisions()).toEqual([]); expect(publishCalls).toBe(0);
  });

  it('setujui draf yang sudah berganti -> 409; komentar tak dikenal -> 404', async () => {
    expect((await post({ commentId: ID, action: 'approve', text: 'teks lain', pin: PIN })).status).toBe(409);
    expect((await post({ commentId: '0000000000000000', action: 'skip', pin: PIN })).status).toBe(404);
    expect(decisions()).toEqual([]);
  });

  it('tolak = teks owner langsung siap kirim dan memicu pengirim; melebihi 150 karakter TikTok ditolak', async () => {
    expect((await post({ commentId: ID, action: 'edit', text: 'x'.repeat(151), pin: PIN })).status).toBe(400);
    const r = await post({ commentId: ID, action: 'edit', text: 'wkwk  gue setuju', pin: PIN });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, state: 'siap-kirim', text: 'wkwk gue setuju' });
    expect(decisions()).toHaveLength(1); expect(decisions()[0]).toMatchObject({ action: 'edit', by: 'owner', text: 'wkwk gue setuju' });
    expect(publishCalls).toBe(1);
  });

  it('lewati tidak memicu pengirim', async () => {
    const before = publishCalls;
    expect((await post({ commentId: ID, action: 'skip', pin: PIN })).status).toBe(200);
    expect(publishCalls).toBe(before);
  });
});

describe('catat lead Mega Class (HTTP)', () => {
  let srv; let port; let root; let leadsFile; const PINL = 'rahasia-456';
  const post = (body, headers = {}) => fetch(`http://127.0.0.1:${port}/api/owner/lead`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: Buffer.from(JSON.stringify(body)) });
  beforeAll(async () => {
    const { recordLead, readLeads } = await import('../scripts/megaclass/leads.mjs');
    root = makeTmp('aao-lead-'); leadsFile = path.join(root, 'leads.jsonl');
    writePinHash(hashPin(PINL), path.join(root, '.env'));
    srv = http.createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
    const handle = createOwner({ base: 'http://127.0.0.1:1', port, repoRoot: root, envFile: path.join(root, '.env'), limiter: createLimiter({ max: 5, windowMs: 60_000 }), deps: { recordLead: (x, o) => recordLead(x, { ...o, file: leadsFile }) } });
    const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    srv.on('request', async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await handle(req, res, u, json))) json(res, 404, {}); });
    globalThis.__readLeads = () => readLeads(leadsFile);
  });
  afterAll(() => srv?.close());

  it('PIN salah dan origin asing ditolak; hasil rusak = 400; lead sah tercatat', async () => {
    expect((await post({ platform: 'tiktok', content: 'MC-001', pin: 'salah-000' })).status).toBe(403);
    expect((await post({ platform: 'tiktok', pin: PINL }, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await post({ platform: 'tiktok', outcome: 'kaya-raya', pin: PINL })).status).toBe(400);
    expect(globalThis.__readLeads()).toEqual([]);
    const ok = await post({ platform: 'tiktok', content: 'MC-001', outcome: 'ngobrol', note: 'minta contoh', pin: PINL });
    expect(ok.status).toBe(200);
    expect(globalThis.__readLeads()).toMatchObject([{ platform: 'tiktok', content: 'MC-001', outcome: 'ngobrol' }]);
  });
});
