// parallel-watch.mjs — uji paralel mandiri: tiap divisi (EdukasiAI, Mega Class, Marketing) dipantau terpisah dari Hub (baca-saja).
// Mencetak satu baris per divisi tiap interval: run sukses/gagal sejak awal, run berjalan, isu aktif, dan tanda MACET bila tidak ada
// aktivitas run > STALL_MIN menit padahal ada isu todo/in_progress. Pemakaian: node scripts/parallel-watch.mjs [menit-interval=5] [jumlah-putaran=12]
const B = 'http://127.0.0.1:3177/api';
const every = Number(process.argv[2] || 5) * 60_000; const rounds = Number(process.argv[3] || 12); const STALL_MIN = 20;
const j = async (p) => (await fetch(B + p, { signal: AbortSignal.timeout(20_000) })).json();
const t0 = Date.now(); const NAMES = ['EdukasiAI', 'Mega Class Digital', 'Marketing Mega Class Digital'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let k = 0; k < rounds; k++) {
  try {
    const cs = await j('/companies');
    const out = [];
    for (const n of NAMES) {
      const c = cs.find((x) => x.name === n); if (!c) { out.push(`${n}: tidak ada`); continue; }
      const runs = (await j(`/companies/${c.id}/heartbeat-runs?limit=300`)); const rs = (runs.runs ?? runs).filter((r) => Date.parse(r.createdAt ?? r.startedAt ?? 0) >= t0);
      const ok = rs.filter((r) => r.status === 'succeeded').length; const bad = rs.filter((r) => ['failed', 'timed_out'].includes(r.status)).length;
      const run = rs.filter((r) => ['running', 'queued'].includes(r.status)).length;
      const issues = await j(`/companies/${c.id}/issues?limit=200`); const open = issues.filter((i) => ['todo', 'in_progress'].includes(i.status)).length;
      const last = Math.max(0, ...(runs.runs ?? runs).map((r) => Date.parse(r.finishedAt ?? r.startedAt ?? r.createdAt ?? 0)));
      const idleMin = Math.round((Date.now() - last) / 60_000);
      const stall = open > 0 && run === 0 && idleMin > STALL_MIN ? ` MACET(${idleMin} mnt)` : '';
      out.push(`${n.replace(' Mega Class Digital', '').replace('Marketing', 'Marketing')}: sukses ${ok}, gagal ${bad}, jalan ${run}, isu terbuka ${open}${stall}`);
    }
    console.log(new Date().toISOString().slice(11, 16) + ' | ' + out.join(' | '));
  } catch (e) { console.log('galat pantau: ' + e.message); }
  await sleep(every);
}
