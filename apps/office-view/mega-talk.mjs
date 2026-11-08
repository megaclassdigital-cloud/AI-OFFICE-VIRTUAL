// mega-talk.mjs — chat owner ↔ Manager Mega Class. Dijawab KODE dari data nyata; teks bebas disimpan sebagai catatan owner
// (owner-notes.jsonl) yang dibaca Manager pada perencanaan berikutnya. Tidak ada issue/brief otomatis dari obrolan, tidak ada kuota LLM.
import { addOwnerNote } from '../../scripts/megaclass/owner-notes.mjs';
import { readPlan } from '../../scripts/megaclass/plan-store.mjs';
import { readState, statusLines } from '../../scripts/megaclass/orchestrator.mjs';
import { publishView } from '../../scripts/megaclass/owner-gate.mjs';

const isStatus = (m) => /\b(sampai mana|status|progres|progress|sedang apa)\b/i.test(m);
export function statusText() {
  const plan = readPlan(); const st = {}; for (const i of plan) st[i.status ?? 'rencana'] = (st[i.status ?? 'rencana'] ?? 0) + 1;
  let lines = []; try { lines = statusLines(readState()); } catch { /* belum ada state */ }
  let pv = null; try { pv = publishView({}); } catch { /* belum ada */ }
  return [`Rencana: ${plan.length} butir (${Object.entries(st).map(([k, v]) => `${k} ${v}`).join(', ') || 'kosong'}).`,
    lines.length ? 'Produksi: ' + lines.join('; ') + '.' : 'Produksi: tidak ada pekerjaan berjalan.',
    pv ? (pv.settings?.paused ? 'Penerbitan: DIJEDA.' : 'Penerbitan aktif.') + (pv.next ? ` Berikutnya ${pv.next.id} → ${pv.next.platform}.` : '') : ''].filter(Boolean).join(' ');
}

export function createMegaTalk({ port, now = () => Date.now() }) {
  let last = 0;
  const sameOrigin = (req) => req.headers.host === `127.0.0.1:${port}` && (!req.headers.origin || req.headers.origin === `http://127.0.0.1:${port}`);
  return async function handle(req, res, u, json) {
    if (!u.pathname.startsWith('/api/mega-talk')) return false;
    try {
      if (u.pathname === '/api/mega-talk/info' && req.method === 'GET') { json(res, 200, { enabled: true, to: 'Manager Mega Class' }); return true; }
      if (u.pathname === '/api/mega-talk/status' && req.method === 'GET') { json(res, 200, { text: statusText() }); return true; }
      if (u.pathname === '/api/mega-talk/message' && req.method === 'POST') {
        if (!sameOrigin(req)) { json(res, 403, { error: 'origin ditolak' }); return true; }
        if (now() - last < 1500) { json(res, 429, { error: 'tunggu beberapa detik antar pesan' }); return true; }
        const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > 16 * 1024) { json(res, 413, { error: 'terlalu besar' }); return true; } chunks.push(c); }
        const text = String(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}').text ?? '').trim();
        if (!text || text.length > 1000) { json(res, 400, { error: 'pesan 1-1000 karakter' }); return true; }
        last = now();
        if (isStatus(text)) { json(res, 200, { kind: 'status', answer: statusText() }); return true; }
        addOwnerNote(text);
        json(res, 200, { kind: 'plan', answer: 'Dicatat sebagai arahan owner. Manager membacanya pada perencanaan berikutnya; arahan tidak membuat konten sendiri dan tidak melewati gerbang approval.' });
        return true;
      }
      json(res, 405, { error: 'metode tidak didukung' }); return true;
    } catch (e) { json(res, 502, { error: String(e?.message ?? e) }); return true; }
  };
}
