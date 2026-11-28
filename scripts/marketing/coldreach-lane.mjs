// coldreach-lane.mjs — jalur riset prospek cold reach, TERPISAH dari antrean artikel (tidak ikut menghitung "tugas terbuka" artikel).
// Dipanggil orkestrator Marketing tiap tick. Satu tugas riset aktif sekali waktu untuk "Prospek Maps dan WhatsApp"; hasil divalidasi KODE lalu masuk
// prospects.jsonl + ledger ('research'). Tidak mengirim pesan; pengiriman WhatsApp menunggu login QR dan melewati canSendNow().
import fs from 'node:fs';
import path from 'node:path';
import { appendEntry } from './coldreach-core.mjs';
import { readyCount, researchTask, validateDraft, needRewrite, rewriteTask, applyRewrites } from './prospects-core.mjs';
const hourOk = (now) => new Date(now.getTime() + 420 * 60000).getUTCHours() >= 5;
import { pickCandidates, readDb } from './db-feed.mjs';

export const LANE = Object.freeze({ minReady: 40, need: 10, maxRunsPerDay: 4, timeoutMin: 30, minFreeMB: 650 });
export const KOTA = ['Tangerang', 'Jakarta Barat', 'Jakarta Selatan', 'Bekasi', 'Depok', 'Bandung', 'Surabaya', 'Semarang', 'Yogyakarta', 'Medan'];
export const KATEGORI = ['klinik kecantikan dan skincare', 'restoran dan kafe', 'bengkel dan jasa otomotif', 'toko bahan bangunan dan furnitur', 'jasa les dan kursus', 'agen properti kecil', 'florist dan toko hadiah', 'jasa laundry dan kebersihan'];

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

/** Murni: apakah lane boleh membuat tugas riset baru sekarang? */
export function shouldStart({ st, ready, freeMemMB, hourWib, runsToday }) {
  if (st?.issueId) return { go: false, why: 'tugas riset masih berjalan' };
  if (hourWib < 5) return { go: false, why: 'jam sepi (00-05 WIB)' };
  if (!(freeMemMB >= LANE.minFreeMB)) return { go: false, why: `RAM ${Math.round(freeMemMB)} MB < ${LANE.minFreeMB}` };
  if (runsToday >= LANE.maxRunsPerDay) return { go: false, why: `batas ${LANE.maxRunsPerDay} riset/hari` };
  if (ready >= LANE.minReady) return { go: false, why: `stok prospek siap ${ready} >= ${LANE.minReady}` };
  return { go: true, why: 'stok prospek kurang' };
}

export function intake({ draftFile, dir, now = Date.now() }) {
  const prospectsFile = path.join(dir, 'prospects.jsonl'); const ledger = path.join(dir, 'ledger.jsonl');
  const existing = rl(prospectsFile); const suppression = rd(path.join(dir, 'suppression.json'), []);
  const r = validateDraft(rd(draftFile, null), { suppression, existing });
  for (const p of r.accepted) { fs.appendFileSync(prospectsFile, JSON.stringify({ ...p, addedAt: new Date(now).toISOString() }) + '\n'); appendEntry(ledger, { type: 'research', prospectId: p.id, source: p.source }, now); }
  return r;
}

/** Satu langkah lane. deps: { j(api), company, agentsByName(), dir, root, log, freeMemMB, now }. Mengembalikan state baru (disimpan pemanggil di st.coldreach). */
export async function tickLane({ j, company, dir, log, freeMemMB, now = new Date(), state = {} }) {
  fs.mkdirSync(dir, { recursive: true });
  const st = { ...state }; const day = now.toISOString().slice(0, 10);
  if (st.day !== day) { st.day = day; st.runsToday = 0; st.rewriteRuns = 0; }
  if (st.issueId) {
    const iss = await j(`/issues/${st.issueId}`).catch(() => null);
    if (iss && iss.status === 'done' && st.mode === 'rewrite') {
      const pf = path.join(dir, 'prospects.jsonl'); const r = applyRewrites(rl(pf), rd(st.draft, null));
      if (r.accepted.length) fs.writeFileSync(pf, r.prospects.map((p) => JSON.stringify(p)).join('\n') + '\n');
      log(`tulis ulang pesan WA selesai: ${r.accepted.length} diterima, ${r.rejected.length} ditolak${r.rejected.length ? ' (' + r.rejected.slice(0, 3).map((x) => `${x.id}: ${x.alasan}`).join('; ') + ')' : ''}`);
      return { ...st, issueId: null, draft: null, mode: null };
    }
    if (iss && iss.status === 'done') {
      const r = intake({ draftFile: st.draft, dir, now: now.getTime() });
      log(`riset prospek selesai: ${r.accepted.length} diterima, ${r.rejected.length} ditolak${r.rejected.length ? ' (' + r.rejected.slice(0, 3).map((x) => `${x.nama}: ${x.alasan}`).join('; ') + ')' : ''}`);
      return { ...st, issueId: null, draft: null };
    }
    const age = (now - new Date(st.at)) / 60000;
    if (!iss || ['cancelled', 'blocked'].includes(iss.status) || age > LANE.timeoutMin) {
      if (iss && !['done', 'cancelled'].includes(iss.status)) await j(`/issues/${st.issueId}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {});
      log(`riset prospek ${iss?.status ?? 'hilang'} / ${Math.round(age)} menit: dilepas`);
      return { ...st, issueId: null, draft: null };
    }
    return st;
  }
  const allP = rl(path.join(dir, 'prospects.jsonl'));
  const redo = needRewrite(allP, 7); // pesan lama yang tidak lolos aturan baru ditulis ulang lebih dulu
  if (redo.length && (st.rewriteRuns ?? 0) < 10 && hourOk(now) && freeMemMB >= LANE.minFreeMB) {
    const agents = await j(`/companies/${company}/agents`); const ag = agents.find((a) => a.name === 'Prospek Maps dan WhatsApp');
    if (ag) {
      const draft = path.join(dir, `rewrite-${day}-${(st.rewriteRuns ?? 0) + 1}.json`); const t = rewriteTask({ draftPath: draft, items: redo });
      const cur = await j(`/agents/${ag.id}`); if (['paused', 'error'].includes(cur.status)) await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} });
      const iss = await j(`/companies/${company}/issues`, { method: 'POST', body: { ...t, assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
      log(`tulis ulang pesan WA dibuat: ${redo.length} pesan tidak lolos aturan baru`);
      return { ...st, issueId: iss.id, at: now.toISOString(), draft, mode: 'rewrite', rewriteRuns: (st.rewriteRuns ?? 0) + 1 };
    }
  }
  const ready = readyCount(allP, rd(path.join(dir, 'suppression.json'), []));
  const d = shouldStart({ st, ready, freeMemMB, hourWib: new Date(now.getTime() + 420 * 60000).getUTCHours(), runsToday: st.runsToday ?? 0 });
  if (!d.go) return st;
  const agents = await j(`/companies/${company}/agents`); const ag = agents.find((a) => a.name === 'Prospek Maps dan WhatsApp'); if (!ag) { log('agen Prospek Maps dan WhatsApp tidak ada'); return st; }
  const n = st.runsToday ?? 0; const kota = KOTA[n % KOTA.length]; const kategori = KATEGORI[(n + new Date(day).getUTCDate()) % KATEGORI.length];
  const draft = path.join(dir, `draft-${day}-${n + 1}.json`);
  const candidates = pickCandidates(readDb(path.resolve(dir, '../../..')), rl(path.join(dir, 'prospects.jsonl')), rd(path.join(dir, 'suppression.json'), []), LANE.need);
  const t = researchTask({ draftPath: draft, kota: candidates[0]?.kota || kota, kategori: candidates[0]?.kategori || kategori, need: LANE.need, candidates });
  const cur = await j(`/agents/${ag.id}`); if (['paused', 'error'].includes(cur.status)) await j(`/agents/${ag.id}/resume`, { method: 'POST', body: {} });
  const iss = await j(`/companies/${company}/issues`, { method: 'POST', body: { ...t, assigneeAgentId: ag.id, status: 'todo', priority: 'low' } });
  log(`riset prospek dibuat: ${kategori} / ${kota} (stok siap ${ready})`);
  return { ...st, issueId: iss.id, at: now.toISOString(), draft, runsToday: n + 1 };
}
