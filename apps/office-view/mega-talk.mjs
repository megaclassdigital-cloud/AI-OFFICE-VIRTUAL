// mega-talk.mjs — chat owner ↔ Manager Mega Class. Dijawab KODE dari data nyata; teks bebas disimpan sebagai catatan owner
// (owner-notes.jsonl) yang dibaca Manager pada perencanaan berikutnya. Tidak ada issue/brief otomatis dari obrolan, tidak ada kuota LLM.
import { summarizePlan } from '../../scripts/megaclass/plan-store.mjs';
import { DEFAULT_RULES } from '../../scripts/megaclass/plan-core.mjs';
import { addOwnerNote } from '../../scripts/megaclass/owner-notes.mjs';
import { readPlan } from '../../scripts/megaclass/plan-store.mjs';
import { readState, statusLines } from '../../scripts/megaclass/orchestrator.mjs';
import { publishView } from '../../scripts/megaclass/owner-gate.mjs';

const API = process.env.AAO_API_BASE ?? 'http://127.0.0.1:3177';
const apiJson = async (p, init = {}) => { const r = await fetch(API + '/api' + p, { signal: AbortSignal.timeout(20000), ...init }); if (!r.ok) throw new Error('Paperclip ' + r.status); return r.json(); };
const isBrainstorm = (m) => /^\s*(manager|strategist|brainstorm|diskusi)\s*:/i.test(m);
/** Konteks untuk Manager sebagai strategist funnel: komposisi target, rencana, catatan owner. Dibangun KODE dari data nyata. */
function strategyContext() {
  const plan = readPlan(); const sum = summarizePlan(plan);
  const r = DEFAULT_RULES;
  return [`Target komposisi funnel: TOFU ${r.mix.tofu * 100}% · MOFU ${r.mix.mofu * 100}% · BOFU ${r.mix.bofu * 100}%; minimal ${r.minBofuPerWeek} BOFU/minggu; maksimal ${r.maxPerWeek} konten/minggu (posting tiap 2 hari).`,
    'Rencana saat ini: ' + (plan.map((i) => `${i.id} ${i.week} ${i.funnel}/${i.format}/${i.angle}/CTA ${i.cta} [${i.status ?? 'rencana'}]`).join('; ') || 'kosong'),
    'Ringkasan per minggu: ' + JSON.stringify(sum)].join('\n');
}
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
  let last = 0; const issues = new Set(); let cache = null;
  const target = async () => {
    if (cache) return cache;
    const co = (await apiJson('/companies')).find((c) => /mega\s*class/i.test(c.name)); if (!co) throw new Error('company Mega Class Digital tidak ditemukan');
    const agents = await apiJson(`/companies/${co.id}/agents`); const mgr = agents.find((a) => a.name === 'Manager'); if (!mgr) throw new Error('agent Manager Mega tidak ada');
    const projects = await apiJson(`/companies/${co.id}/projects`).catch(() => []);
    return (cache = { companyId: co.id, managerId: mgr.id, projectId: projects[0]?.id ?? null });
  };
  const sameOrigin = (req) => req.headers.host === `127.0.0.1:${port}` && (!req.headers.origin || req.headers.origin === `http://127.0.0.1:${port}`);
  return async function handle(req, res, u, json) {
    if (!u.pathname.startsWith('/api/mega-talk')) return false;
    try {
      if (u.pathname === '/api/mega-talk/info' && req.method === 'GET') { json(res, 200, { enabled: true, to: 'Manager Mega Class' }); return true; }
      if (u.pathname === '/api/mega-talk/status' && req.method === 'GET') { json(res, 200, { text: statusText() }); return true; }
      if (u.pathname === '/api/mega-talk/thread' && req.method === 'GET') {
        const id = u.searchParams.get('issue') ?? ''; if (!issues.has(id)) { json(res, 404, { error: 'issue bukan dari panel ini' }); return true; }
        const [issue, comments] = await Promise.all([apiJson(`/issues/${id}`), apiJson(`/issues/${id}/comments`)]);
        json(res, 200, { status: issue.status, comments: comments.slice().reverse().map((c) => ({ kind: c.authorAgentId ? 'agent' : 'owner', body: String(c.body ?? ''), at: c.createdAt })) }); return true;
      }
      if (u.pathname === '/api/mega-talk/message' && req.method === 'POST') {
        if (!sameOrigin(req)) { json(res, 403, { error: 'origin ditolak' }); return true; }
        if (now() - last < 1500) { json(res, 429, { error: 'tunggu beberapa detik antar pesan' }); return true; }
        const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > 16 * 1024) { json(res, 413, { error: 'terlalu besar' }); return true; } chunks.push(c); }
        const text = String(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}').text ?? '').trim();
        if (!text || text.length > 1000) { json(res, 400, { error: 'pesan 1-1000 karakter' }); return true; }
        last = now();
        if (isStatus(text)) { json(res, 200, { kind: 'status', answer: statusText() }); return true; }
        if (isBrainstorm(text)) {
          const q = text.replace(/^\s*[a-z]+\s*:/i, '').trim(); const t = await target();
          const body = `[DISKUSI STRATEGI dengan owner. BUKAN brief produksi: jangan membuat issue anak, jangan mengubah rencana atau berkas, jangan memulai produksi.]
Peranmu: strategist funnel Mega Class Digital (agensi jasa digital B2B: website, branding, otomasi). Jawab sebagai rekan brainstorming: usulkan sudut konten per tahap funnel (TOFU perhatian, MOFU kepercayaan, BOFU ajakan), KPI yang diukur tiap tahap, dan alasan dari data. Sebut asumsi. Jawaban ringkas (maks 12 butir), bahasa Indonesia. Tulis jawabannya sebagai KOMENTAR pada issue ini, lalu tandai issue selesai. Bila owner setuju, usulan dimasukkan ke rencana lewat perencanaan terjadwal, bukan olehmu sekarang.

KONTEKS NYATA:
${strategyContext()}

PERTANYAAN OWNER:
${q}`;
          const issue = await apiJson(`/companies/${t.companyId}/issues`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ title: 'Diskusi strategi: ' + q.replace(/\s+/g, ' ').slice(0, 60), description: body, status: 'todo', projectId: t.projectId, assigneeAgentId: t.managerId }), 'utf8') });
          issues.add(issue.id); json(res, 200, { kind: 'issue', issueId: issue.id, answer: 'Pertanyaan dikirim ke Manager sebagai diskusi strategi; jawabannya muncul di sini.' }); return true;
        }
        addOwnerNote(text);
        json(res, 200, { kind: 'plan', answer: 'Dicatat sebagai arahan owner (untuk diskusi strategi dengan Manager, awali pesan dengan "manager:"). Manager membacanya pada perencanaan berikutnya; arahan tidak membuat konten sendiri dan tidak melewati gerbang approval.' });
        return true;
      }
      json(res, 405, { error: 'metode tidak didukung' }); return true;
    } catch (e) { json(res, 502, { error: String(e?.message ?? e) }); return true; }
  };
}
