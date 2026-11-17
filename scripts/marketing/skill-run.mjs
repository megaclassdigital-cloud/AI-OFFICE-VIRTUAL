// Runner skrip skill Marketing: cara agen MENJALANKAN skrip di dalam skill (bukan hanya membaca .md).
//   node scripts/marketing/skill-run.mjs <skill> <skrip.py> [argumen skrip...]
//   node scripts/marketing/skill-run.mjs --list [skill]
// Gerbang (kode, bukan LLM): skill harus TRUSTED+enabled di INDEX, skrip harus terdaftar, SHA-256 berkas harus sama dengan INDEX
// (berkas diubah = ditolak), lingkungan dibersihkan (rahasia .env TIDAK diwariskan kecuali yang dideklarasikan skill), batas waktu dan ukuran
// keluaran, jalankan di folder kerja terpisah, tiap jalan dicatat ke workspace/skill-runs/log.jsonl.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SKILLS = path.join(ROOT, "divisions/marketing/skills");
const RUNS = path.join(ROOT, "workspace/skill-runs");
const TIMEOUT_MS = Number(process.env.AAO_SKILL_TIMEOUT_MS) || 60_000;
const MAX_OUT = 256 * 1024;
const PY_CANDIDATES = [
  process.env.AAO_PYTHON,
  path.join(process.env.LOCALAPPDATA || "", "Programs/Python/Python314/python.exe"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Python/Python313/python.exe"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Python/Python312/python.exe"),
].filter(Boolean);

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

export function loadIndex(file = path.join(SKILLS, "INDEX.json")) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function findPython() {
  return PY_CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
}

/** Gerbang murni: kembalikan { ok, reason, skill, script }. Tidak menjalankan apa pun. */
export function gate(index, skillName, scriptRel, skillsDir = SKILLS) {
  const skill = index.skills.find((s) => s.name === skillName);
  if (!skill) return { ok: false, reason: `skill '${skillName}' tidak ada` };
  if (!skill.enabled || skill.trust !== "TRUSTED") return { ok: false, reason: `skill '${skillName}' tidak aktif (${skill.trust})` };
  const rel = String(scriptRel).replace(/\\/g, "/");
  if (rel.includes("..") || path.isAbsolute(rel)) return { ok: false, reason: "jalur skrip tidak valid" };
  const script = skill.scripts.find((s) => s.file === rel || s.file === `scripts/${rel}`);
  if (!script) return { ok: false, reason: `skrip '${rel}' tidak terdaftar di skill '${skillName}'` };
  const file = path.join(skillsDir, skillName, script.file);
  if (!fs.existsSync(file)) return { ok: false, reason: "berkas skrip hilang" };
  const want = skill.files[script.file];
  if (!want || sha(fs.readFileSync(file)) !== want) return { ok: false, reason: `SHA-256 ${script.file} tidak cocok dengan INDEX (berkas diubah): ditolak` };
  return { ok: true, skill, script, file };
}

function dotenv() {
  const env = {};
  try { for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2]; } } catch { /* tanpa .env */ }
  return env;
}

export function cleanEnv(skill, secrets = dotenv()) {
  const base = { SystemRoot: process.env.SystemRoot, PATH: process.env.SystemRoot ? `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}` : "", TEMP: process.env.TEMP, TMP: process.env.TEMP, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" };
  const missing = [];
  for (const k of skill.requiresEnv ?? []) { if (secrets[k]) base[k] = secrets[k]; else missing.push(k); }
  return { env: base, missing };
}

export async function runSkillScript(skillName, scriptRel, args = [], { index = loadIndex(), timeoutMs = TIMEOUT_MS } = {}) {
  const g = gate(index, skillName, scriptRel);
  if (!g.ok) return { ok: false, code: "ditolak", reason: g.reason };
  const py = findPython();
  if (!py) return { ok: false, code: "tanpa-python", reason: "Python tidak ditemukan (set AAO_PYTHON)" };
  const { env, missing } = cleanEnv(g.skill);
  if (missing.length) return { ok: false, code: "kunci-kurang", reason: `skill '${skillName}' butuh ${missing.join(", ")} di .env` };
  const runId = new Date().toISOString().replace(/[:.]/g, "-") + "-" + skillName;
  const cwd = path.join(RUNS, runId);
  fs.mkdirSync(cwd, { recursive: true });
  const t0 = Date.now();
  const res = await new Promise((resolve) => {
    // -I: mode terisolasi (tanpa PYTHONPATH/cwd di sys.path); -B: tanpa .pyc
    const child = spawn(py, ["-I", "-X", "utf8", "-B", g.file, ...args.map(String)], { cwd, env, windowsHide: true });
    let out = "", err = "", timedOut = false;
    const cut = (s, d) => (s + d).length > MAX_OUT ? (s + d).slice(0, MAX_OUT) + "\n[keluaran dipotong]" : s + d;
    child.stdout.on("data", (d) => { out = cut(out, d); });
    child.stderr.on("data", (d) => { err = cut(err, d); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err, timedOut }); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out, err: String(e.message), timedOut }); });
  });
  const result = { ok: res.code === 0 && !res.timedOut, code: res.timedOut ? "waktu-habis" : res.code === 0 ? "ok" : "gagal", exit: res.code, stdout: res.out, stderr: res.err.slice(0, 4000), runDir: cwd, ms: Date.now() - t0 };
  try { fs.appendFileSync(path.join(RUNS, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), skill: skillName, script: g.script.file, argc: args.length, ok: result.ok, code: result.code, ms: result.ms, caps: g.script.caps }) + "\n"); } catch { /* log gagal tidak boleh menggagalkan */ }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [a, b, ...rest] = process.argv.slice(2);
  if (!a || a === "--help") { console.log("pakai: skill-run.mjs <skill> <skrip.py> [argumen...] | --list [skill]"); process.exit(a ? 0 : 64); }
  const index = loadIndex();
  if (a === "--list") {
    for (const s of index.skills.filter((x) => !b || x.name === b)) console.log(`${s.name}${s.enabled ? "" : " (nonaktif)"}: ${s.scripts.map((x) => x.file.replace(/^scripts\//, "") + (x.caps.length ? `[${x.caps.join(",")}]` : "")).join(", ") || "(tanpa skrip)"}`);
    process.exit(0);
  }
  const r = await runSkillScript(a, b, rest, { index });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr + "\n");
  if (!r.ok) { console.error(`[skill-run] ${r.code}${r.reason ? ": " + r.reason : ""}`); process.exit(r.exit && r.exit > 0 ? r.exit : 2); }
}
