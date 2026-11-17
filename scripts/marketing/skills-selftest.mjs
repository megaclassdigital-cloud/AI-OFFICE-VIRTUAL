// Bukti skrip skill benar-benar bisa dijalankan: tiap skrip dipanggil lewat runner (--help), laporan lulus/gagal.
//   node scripts/marketing/skills-selftest.mjs
import { loadIndex, runSkillScript } from "./skill-run.mjs";

const index = loadIndex();
let pass = 0; const fail = [];
for (const s of index.skills) {
  if (!s.enabled) continue;
  for (const sc of s.scripts) {
    const r = await runSkillScript(s.name, sc.file, ["--help"], { index, timeoutMs: 30_000 });
    if (r.ok) pass++; else fail.push(`${s.name}/${sc.file}: ${r.code} ${r.reason ?? r.stderr?.split("\n").filter(Boolean).pop() ?? ""}`.slice(0, 200));
  }
}
console.log(`skrip lulus --help: ${pass} | gagal: ${fail.length}`);
for (const f of fail) console.log("  GAGAL", f);
process.exit(fail.length ? 2 : 0);
