// usage-core.mjs — pure aggregation of Paperclip heartbeat-run usage (tokens) per agent, per day, per content, plus waste signals.
// No I/O here; usage-report.mjs fetches the runs. Tokens come from run.usageJson (inputTokens/outputTokens/cachedInputTokens), counted from the very first run.

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const FAILED = new Set(['failed', 'error', 'timed_out']);

/** One run -> normalized usage row. `agentName` maps agentId -> display name. */
export function runRow(run, agentName = {}, issueMap = {}) {
  const u = run.usageJson ?? {};
  const input = num(u.inputTokens); const output = num(u.outputTokens); const cached = num(u.cachedInputTokens);
  const text = `${run.error ?? ''} ${run.errorCode ?? ''}`;
  return {
    id: run.id, agent: agentName[run.agentId] ?? String(run.agentId ?? '').slice(0, 8), model: u.model ?? null, status: run.status,
    startedAt: run.startedAt ?? run.createdAt ?? null, input, output, cached, total: input + output,
    // contentId: the EDU-n the run worked on, when the run context records it.
    contentId: issueMap[run.contextSnapshot?.issueId] ?? contentIdOf(run),
    limitHit: /hit your .{0,20}limit|usage limit|rate.?limit|quota|\b429\b/i.test(text) || /hit your .{0,20}limit/i.test(String(run.resultJson?.result ?? '')),
    freshSession: u.freshSession === true,
    durationMs: run.startedAt && run.finishedAt ? Math.max(0, Date.parse(run.finishedAt) - Date.parse(run.startedAt)) : 0,
  };
}

export function contentIdOf(run) {
  const s = JSON.stringify(run.contextSnapshot ?? {});
  const m = /EDU-\d+/.exec(s);
  return m ? m[0] : null;
}

const bump = (map, key, row) => {
  const a = map.get(key) ?? { key, runs: 0, input: 0, output: 0, cached: 0, total: 0, failed: 0, wastedTokens: 0, limitHits: 0, fresh: 0 };
  a.runs++; a.input += row.input; a.output += row.output; a.cached += row.cached; a.total += row.total;
  if (FAILED.has(row.status)) { a.failed++; a.wastedTokens += row.total; }
  if (row.limitHit) a.limitHits++;
  if (row.freshSession) a.fresh++;
  map.set(key, a);
};

export const dayOf = (iso, offsetMin = 420) => (iso ? new Date(Date.parse(iso) + offsetMin * 60_000).toISOString().slice(0, 10) : 'unknown');

/** Aggregate rows: totals, byAgent, byModel, byDay, byContent (top spenders), first/last run. */
export function aggregate(rows) {
  const byAgent = new Map(); const byModel = new Map(); const byDay = new Map(); const byContent = new Map();
  const total = { key: 'total', runs: 0, input: 0, output: 0, cached: 0, total: 0, failed: 0, wastedTokens: 0, limitHits: 0, fresh: 0 };
  let first = null; let last = null;
  for (const r of rows) {
    bump(byAgent, r.agent, r); bump(byModel, r.model ?? 'unknown', r); bump(byDay, dayOf(r.startedAt), r);
    if (r.contentId) bump(byContent, r.contentId, r);
    const t = new Map([['total', total]]); bump(t, 'total', r); Object.assign(total, t.get('total'));
    if (r.startedAt && (!first || r.startedAt < first)) first = r.startedAt;
    if (r.startedAt && (!last || r.startedAt > last)) last = r.startedAt;
  }
  const sorted = (m, by = 'total') => [...m.values()].sort((a, b) => b[by] - a[by]);
  return { total, first, last, byAgent: sorted(byAgent), byModel: sorted(byModel), byDay: [...byDay.values()].sort((a, b) => a.key.localeCompare(b.key)), byContent: sorted(byContent) };
}

/**
 * Waste findings (deterministic, evidence-only). Each: { agent, severity, finding, evidence, suggestion }.
 * Heuristics: (1) tokens burned in failed/limit-hit runs, (2) agents whose average tokens per run is far above the median agent,
 * (3) contents re-run many times (retry loops), (4) high share of fresh sessions (context re-read every run).
 */
export function findWaste(agg, { minRuns = 5 } = {}) {
  const out = [];
  const grand = agg.total.total || 1;
  for (const a of agg.byAgent) {
    if (a.runs < minRuns) continue;
    const wasteShare = a.wastedTokens / (a.total || 1);
    if (a.wastedTokens > 0 && wasteShare >= 0.15) out.push({ agent: a.key, severity: wasteShare >= 0.3 ? 'tinggi' : 'sedang', finding: `${Math.round(wasteShare * 100)}% token ${a.key} terbuang di run yang gagal`, evidence: `${a.failed} dari ${a.runs} run gagal, ${a.wastedTokens.toLocaleString('id-ID')} token`, suggestion: 'perkuat gerbang praperiksa sebelum agent dipanggil dan hindari retry penuh untuk galat yang bisa dirapikan kode' });
  }
  const avgs = agg.byAgent.filter((a) => a.runs >= minRuns).map((a) => a.total / a.runs).sort((x, y) => x - y);
  const median = avgs.length ? avgs[Math.floor((avgs.length - 1) / 2)] : 0;
  for (const a of agg.byAgent) {
    if (a.runs < minRuns || !median) continue;
    const avg = a.total / a.runs;
    if (avg > median * 2.5 && a.total / grand >= 0.2) out.push({ agent: a.key, severity: 'sedang', finding: `${a.key} rata-rata ${Math.round(avg).toLocaleString('id-ID')} token per run (${(avg / median).toFixed(1)}x median agent)`, evidence: `${Math.round((a.total / grand) * 100)}% dari seluruh token`, suggestion: 'pangkas konteks yang dibaca ulang tiap run (instruksi, riwayat, berkas besar) atau pecah tugas' });
    if (a.runs >= minRuns && a.fresh / a.runs >= 0.8 && avg > median) out.push({ agent: a.key, severity: 'rendah', finding: `${Math.round((a.fresh / a.runs) * 100)}% run ${a.key} memakai sesi baru`, evidence: `${a.fresh} dari ${a.runs} run`, suggestion: 'sesi baru membaca ulang seluruh konteks; pertimbangkan melanjutkan sesi untuk putaran perbaikan yang sama' });
  }
  for (const c of agg.byContent.slice(0, 5)) {
    const share = c.total / grand;
    if (c.runs >= 12 || share >= 0.1) out.push({ agent: '*', severity: c.runs >= 25 ? 'tinggi' : 'sedang', finding: `${c.key} memakan ${c.runs} run dan ${Math.round(share * 100)}% token`, evidence: `${c.total.toLocaleString('id-ID')} token, ${c.failed} run gagal`, suggestion: 'konten yang berputar lama sebaiknya dihentikan lebih dini dan diserahkan ke owner' });
  }
  return out.sort((a, b) => ({ tinggi: 0, sedang: 1, rendah: 2 })[a.severity] - ({ tinggi: 0, sedang: 1, rendah: 2 })[b.severity]);
}

/** Kunci periode dari hari "YYYY-MM-DD": hari = dirinya, bulan = "YYYY-MM", minggu = tanggal Senin minggu itu. */
export function periodKey(day, period) {
  if (period === 'bulan') return day.slice(0, 7);
  if (period === 'minggu') { const d = new Date(day + 'T00:00:00Z'); const back = (d.getUTCDay() + 6) % 7; return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10); }
  return day;
}

/** Kelompokkan baris ringkas {d,a,c,i,o,t,f} per periode (hari|minggu|bulan), urut waktu. */
export function groupByPeriod(rows, period) {
  const m = new Map();
  for (const r of rows) { const k = periodKey(r.d, period); const a = m.get(k) ?? { key: k, runs: 0, total: 0, input: 0, output: 0, wasted: 0 }; a.runs++; a.total += r.t; a.input += r.i; a.output += r.o; if (r.f) a.wasted += r.t; m.set(k, a); }
  return [...m.values()].sort((x, y) => x.key.localeCompare(y.key));
}

/** Token per konten (EDU-n) untuk baris dengan hari >= fromDay (tanpa batas bila kosong), terbesar dulu. */
export function perContent(rows, fromDay = '') {
  const m = new Map();
  for (const r of rows) { if (!r.c || (fromDay && r.d < fromDay)) continue; const a = m.get(r.c) ?? { key: r.c, runs: 0, total: 0, input: 0, output: 0, wasted: 0, agents: {} }; a.runs++; a.total += r.t; a.input += r.i; a.output += r.o; if (r.f) a.wasted += r.t; a.agents[r.a] = (a.agents[r.a] ?? 0) + r.t; m.set(r.c, a); }
  return [...m.values()].sort((x, y) => y.total - x.total);
}
