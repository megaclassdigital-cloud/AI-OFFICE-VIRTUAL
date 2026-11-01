#!/usr/bin/env node
// usage-report.mjs — token usage for every division, counted from the first run ever recorded by Paperclip.
// Usage: node scripts/usage-report.mjs [--json] [--api http://127.0.0.1:3177/api]
import { runRow, aggregate, findWaste, dayOf, FAILED } from './usage-core.mjs';

const get = async (api, p) => { const r = await fetch(api + p, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };

/** Fetch all runs of every division (company) and build the report. Company "Office Mega Class" is not ours and is skipped. */
export async function buildUsageReport(api = 'http://127.0.0.1:3177/api') {
  const companies = (await get(api, '/companies')).filter((c) => !/office mega class/i.test(c.name));
  const divisions = [];
  for (const c of companies) {
    const agents = await get(api, `/companies/${c.id}/agents`);
    const names = Object.fromEntries(agents.map((a) => [a.id, a.name]));
    const runs = await get(api, `/companies/${c.id}/heartbeat-runs?limit=100000`);
    if (!runs.length) continue;
    // Issue tahap (internal) dipetakan ke konten induknya (EDU-n) supaya token per konten terlihat.
    const issues = await get(api, `/companies/${c.id}/issues?limit=5000`).then((x) => (Array.isArray(x) ? x : x.issues ?? [])).catch(() => []);
    const byId = new Map(issues.map((i) => [i.id, i]));
    const issueMap = {};
    for (const i of issues) { const top = i.parentId && byId.get(i.parentId) ? byId.get(i.parentId) : i; issueMap[i.id] = /^EDU-\d+$/.test(top.identifier ?? '') ? top.identifier : /^EDU-\d+/.exec(top.title ?? '')?.[0] ?? null; }
    const rows = runs.map((r) => runRow(r, names, issueMap));
    const agg = aggregate(rows);
    // Baris ringkas per run (hari WIB, agent, konten, token): UI memfilter per hari/minggu/bulan dan per konten tanpa meminta ulang ke server.
    const compact = rows.filter((r) => r.startedAt).map((r) => ({ d: dayOf(r.startedAt), a: r.agent, c: r.contentId, i: r.input, o: r.output, t: r.total, f: FAILED.has(r.status) ? 1 : 0 }));
    divisions.push({ division: c.name, ...agg, findings: findWaste(agg), rows: compact });
  }
  return { generatedAt: new Date().toISOString(), note: 'Token dihitung dari run pertama yang tercatat di Paperclip. Run adapter langganan tertentu dapat melaporkan 0 token (tidak terukur).', divisions };
}

const fmt = (n) => Math.round(n).toLocaleString('id-ID');
if (process.argv[1] && process.argv[1].endsWith('usage-report.mjs')) {
  const a = process.argv.slice(2);
  const api = a.includes('--api') ? a[a.indexOf('--api') + 1] : 'http://127.0.0.1:3177/api';
  const rep = await buildUsageReport(api);
  if (a.includes('--json')) console.log(JSON.stringify(rep));
  else for (const d of rep.divisions) {
    console.log(`\n== ${d.division}: ${fmt(d.total.total)} token (masuk ${fmt(d.total.input)}, keluar ${fmt(d.total.output)}, cache ${fmt(d.total.cached)}) dalam ${d.total.runs} run, ${d.first?.slice(0, 10)} s/d ${d.last?.slice(0, 10)}`);
    for (const x of d.byAgent) console.log(`  ${x.key.padEnd(11)} ${String(x.runs).padStart(4)} run ${fmt(x.total).padStart(12)} token  gagal ${x.failed}  terbuang ${fmt(x.wastedTokens)}`);
    console.log('  Model:', d.byModel.map((m) => `${m.key} ${fmt(m.total)}`).join(' | '));
    console.log('  Konten teratas:', d.byContent.slice(0, 5).map((m) => `${m.key} ${fmt(m.total)} (${m.runs} run)`).join(' | '));
    for (const f of d.findings) console.log(`  [${f.severity}] ${f.finding} — ${f.evidence}`);
  }
}
