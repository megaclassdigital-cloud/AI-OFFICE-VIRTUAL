import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
const DIR = vi.hoisted(() => { const fs = require('node:fs'); const os = require('node:os'); const p = require('node:path'); const d = fs.mkdtempSync(p.join(os.tmpdir(), 'mc-talk-')); process.env.AAO_MEGACLASS_DIR = d; return d; });
import http from 'node:http';
import { createMegaTalk } from '../apps/office-view/mega-talk.mjs';
import { readOwnerNotes, notesContext } from '../scripts/megaclass/owner-notes.mjs';

describe('chat Manager Mega Class (kode)', () => {
  let srv; let port; let t = 1000;
  const call = (p, o = {}) => fetch(`http://127.0.0.1:${port}${p}`, o);
  const msg = (text, headers = {}) => call('/api/mega-talk/message', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ text }) });
  beforeAll(async () => {
    srv = http.createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
    const h = createMegaTalk({ port, now: () => (t += 5000) });
    srv.on('request', async (req, res) => { const u = new URL(req.url, 'http://x'); const J = (rs, c, b) => { rs.writeHead(c, { 'content-type': 'application/json' }); rs.end(JSON.stringify(b)); }; if (!(await h(req, res, u, J))) J(res, 404, {}); });
  });
  afterAll(() => srv.close());
  it('status dijawab dari data nyata', async () => { const j = await (await msg('sampai mana?')).json(); expect(j.kind).toBe('status'); expect(j.answer).toMatch(/Rencana:/); });
  it('teks bebas dicatat sebagai arahan, tidak membuat konten', async () => {
    const j = await (await msg('fokus ke UMKM kuliner minggu ini')).json(); expect(j.kind).toBe('plan');
    const n = readOwnerNotes(); expect(n.at(-1).text).toMatch(/UMKM/); expect(notesContext(n)).toMatch(/Arahan owner/);
  });
  it('origin asing ditolak, pesan kosong ditolak', async () => {
    expect((await msg('x', { origin: 'http://evil.example' })).status).toBe(403);
    expect((await msg('   ')).status).toBe(400);
  });
});
