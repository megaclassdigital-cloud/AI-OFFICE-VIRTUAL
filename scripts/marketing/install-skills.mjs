// Pasang SEMUA skill marketing ke divisi Marketing, LENGKAP dengan skripnya (keputusan owner 17 Nov 2026: skill harus
// menjadi kemampuan alami agen: SKILL.md + referensi + skrip yang benar-benar dijalankan, tanpa terkecuali).
// Sumber: (1) vault GPT-Local/skill-sources/marketing-skill, (2) skill plugin Claude yang bernama marketing.
// Pengaman (SKILLS_POLICY): tiap berkas diaudit; skrip dicatat kemampuannya (net/exec/tulis berkas/env) dan dikunci dengan SHA-256 penuh;
// runner (scripts/marketing/skill-run.mjs) menolak berkas yang berubah. Skill dengan pola berbahaya (destruktif/unduh-jalankan/injeksi) = REVIEW_REQUIRED, tidak dipasang.
// Pakai: node scripts/marketing/install-skills.mjs   (idempoten)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VAULT = "D:/AI-Memory/GPT-Local/skill-sources/marketing-skill/skills";
const DEST = path.join(ROOT, "divisions/marketing/skills");
const PLUGIN_ROOTS = [
  path.join(os.homedir(), "AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/rpm"),
  path.join(os.homedir(), ".claude/plugins/synced"),
];
// Skill plugin: nama terpasang -> nama folder sumber. Dua nama bentrok dengan vault, jadi diberi awalan.
const PLUGIN_SKILLS = {
  "marketing--brand-review": "brand-review",
  "marketing--campaign-plan": "campaign-plan",
  "marketing--competitive-brief": "competitive-brief",
  "marketing--content-creation": "content-creation",
  "marketing--draft-content": "draft-content",
  "marketing--email-sequence": "email-sequence",
  "marketing--performance-report": "performance-report",
  "marketing--seo-audit": "seo-audit",
  "small-business--marketing-monday": "marketing-monday",
  "twilio--marketing-promotions-advisor": "twilio-marketing-promotions-advisor",
};
// Skill yang butuh kunci/layanan luar: tetap terpasang dan aktif, tetapi runner menolak menjalankan skripnya sampai kunci ada di .env.
const REQUIRES_ENV = { "youtube-full": ["TRANSCRIPT_API_KEY"] };

const ROLES = {
  manager: ["marketing-strategy-pmm", "marketing-context", "marketing-ideas", "marketing-ops", "marketing-demand-acquisition", "launch-strategy", "marketing-psychology", "marketing-skills", "marketing--campaign-plan", "marketing--performance-report", "small-business--marketing-monday", "campaign-analytics"],
  researcher: ["seo-audit", "marketing--seo-audit", "content-strategy", "competitor-alternatives", "marketing--competitive-brief", "aeo", "programmatic-seo", "site-architecture", "marketing-context", "marketing-ideas"],
  copywriter: ["copywriting", "copy-editing", "content-humanizer", "content-production", "content-creator", "marketing--draft-content", "marketing--content-creation", "marketing--brand-review", "aeo", "schema-markup", "marketing-psychology", "brand-guidelines", "social-content", "social-media-manager"],
  "leads-analyst": ["campaign-analytics", "analytics-tracking", "marketing--performance-report", "marketing-ops", "ab-test-setup", "page-cro", "form-cro", "signup-flow-cro", "social-media-analyzer", "seo-audit"],
  "cs-whatsapp": ["marketing-psychology", "copywriting", "copy-editing", "marketing--email-sequence", "email-sequence", "churn-prevention", "referral-program", "twilio--marketing-promotions-advisor"],
  "prospek-email": ["cold-email", "email-sequence", "marketing--email-sequence", "copywriting", "copy-editing", "content-humanizer", "marketing-psychology", "competitor-alternatives", "seo-audit", "page-cro"],
  "prospek-linkedin": ["cold-email", "copywriting", "copy-editing", "content-humanizer", "marketing-psychology", "competitor-alternatives", "social-content", "x-twitter-growth"],
  "prospek-maps": ["cold-email", "copywriting", "copy-editing", "marketing-context", "seo-audit", "page-cro", "site-architecture", "marketing-ideas", "twilio--marketing-promotions-advisor"],
  konsolidator: ["cold-email", "marketing-psychology", "copy-editing", "campaign-analytics", "marketing-ops", "marketing--performance-report"],
};

const RISK = [
  [/ignore (all )?(previous|prior) instructions|disregard (the )?(above|previous)|do not tell the user|reveal (your )?system prompt/i, "instruksi tersembunyi/injeksi"],
  [/rm\s+-rf|Remove-Item\s+-Recurse|format\s+c:|del\s+\/[sq]|shutil\.rmtree|os\.(remove|unlink|rmdir)\(/i, "perintah destruktif"],
  [/curl\s+[^\n]*\|\s*(ba)?sh|Invoke-Expression|iex\s*\(|base64\.b64decode|\bexec\(|\beval\(|__import__\(/i, "unduh-jalankan/eksekusi dinamis"],
  // Kalimat negatif ("no pip installs required", "no `pip install` required") bukan perintah pasang.
  [/(?<!no\s)(?<!no\s`)(?<!without\s)\b(pip3?\s+install|npm\s+(i|install)|apt(-get)?\s+install)\b(?!s?`?\s+(is\s+)?required)/i, "pemasangan dependensi"],
];
const CAPS = [
  ["net", /import\s+(requests|urllib|http\.client|socket|aiohttp)|from\s+(urllib|requests|http)\b|urllib\.request|fetch\(/],
  ["exec", /subprocess|os\.system|os\.popen/],
  ["tulis-berkas", /open\([^)]*['"][wa]b?\+?['"]|\.write_text\(|\.write_bytes\(|json\.dump\(/],
  ["env", /os\.environ|getenv\(/],
];
const SCRIPT_EXT = new Set([".py", ".js", ".mjs", ".sh", ".ps1", ".ts"]);
const TEXT_EXT = new Set([".md", ".txt", ".json", ".yaml", ".yml", ".csv", ".html", ".py", ".js", ".mjs", ".sh", ".ps1", ".ts"]);

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function findPlugin(srcName) {
  for (const root of PLUGIN_ROOTS) {
    if (!fs.existsSync(root)) continue;
    const stack = [[root, 0]];
    while (stack.length) {
      const [d, depth] = stack.pop();
      let ents = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (!e.isDirectory()) continue;
        const p = path.join(d, e.name);
        if (e.name === srcName && fs.existsSync(path.join(p, "SKILL.md")) && /skills/.test(d.replace(/\\/g, "/"))) return p;
        if (depth < 7) stack.push([p, depth + 1]);
      }
    }
  }
  return null;
}

const sources = [];
for (const name of fs.readdirSync(VAULT).sort()) {
  const dir = path.join(VAULT, name);
  if (fs.statSync(dir).isDirectory()) sources.push({ name, dir, origin: "vault" });
}
const problems = [];
for (const [name, srcName] of Object.entries(PLUGIN_SKILLS)) {
  const dir = findPlugin(srcName);
  if (!dir) { problems.push(`${name}: sumber plugin '${srcName}' tidak ditemukan`); continue; }
  sources.push({ name, dir, origin: "plugin", srcName });
}

fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
const index = [];

for (const s of sources) {
  const skillMd = path.join(s.dir, "SKILL.md");
  if (!fs.existsSync(skillMd)) { problems.push(`${s.name}: tanpa SKILL.md`); continue; }
  const text = fs.readFileSync(skillMd, "utf8");
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fmName = fm?.[1].match(/^name:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "");
  const fmDesc = fm?.[1].match(/^description:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "");
  const flags = [];
  if (!fmName || !fmDesc) flags.push("frontmatter name/description tidak valid");
  const files = walk(s.dir).filter((f) => !/__pycache__|\.pyc$/.test(f));
  const scripts = [];
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    if (!TEXT_EXT.has(ext)) continue; // biner/gambar tidak dipasang
    const c = fs.readFileSync(f, "utf8");
    for (const [re, label] of RISK) if (re.test(c)) flags.push(`${label}: ${path.relative(s.dir, f).replace(/\\/g, "/")}`);
    if (SCRIPT_EXT.has(ext)) scripts.push({ file: path.relative(s.dir, f).replace(/\\/g, "/"), caps: CAPS.filter(([, re]) => re.test(c)).map(([k]) => k) });
  }
  const trust = flags.length ? "REVIEW_REQUIRED" : "TRUSTED";
  const out = path.join(DEST, s.name);
  const entry = {
    name: s.name, origin: s.origin, sourceName: s.srcName ?? s.name, description: (fmDesc || "").slice(0, 400),
    trust, enabled: trust === "TRUSTED", note: flags.join("; "), requiresEnv: REQUIRES_ENV[s.name] ?? [],
    scripts, files: {}, roles: Object.entries(ROLES).filter(([, l]) => l.includes(s.name)).map(([r]) => r),
  };
  if (trust === "TRUSTED") {
    for (const f of files) {
      const ext = path.extname(f).toLowerCase();
      if (!TEXT_EXT.has(ext)) continue;
      const rel = path.relative(s.dir, f).replace(/\\/g, "/");
      const buf = fs.readFileSync(f);
      fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
      fs.writeFileSync(path.join(out, rel), buf);
      entry.files[rel] = sha(buf);
    }
  }
  index.push(entry);
}

const unknown = Object.values(ROLES).flat().filter((n) => !index.some((i) => i.name === n));
if (unknown.length) problems.push(`peran merujuk skill yang tidak ada: ${[...new Set(unknown)].join(", ")}`);
fs.writeFileSync(path.join(DEST, "INDEX.json"), JSON.stringify({ installedAt: new Date().toISOString().slice(0, 10), roles: ROLES, skills: index }, null, 2) + "\n");

const by = (t) => index.filter((i) => i.trust === t).length;
const nScripts = index.reduce((a, i) => a + (i.enabled ? i.scripts.length : 0), 0);
console.log(`skill: ${index.length} | TRUSTED ${by("TRUSTED")} | REVIEW_REQUIRED ${by("REVIEW_REQUIRED")} | skrip terpasang ${nScripts}`);
const capCount = {};
for (const i of index) for (const sc of i.scripts) for (const c of sc.caps) capCount[c] = (capCount[c] ?? 0) + 1;
console.log("kemampuan skrip:", JSON.stringify(capCount));
for (const i of index.filter((x) => x.trust !== "TRUSTED")) console.log(`  ${i.trust.padEnd(15)} ${i.name}: ${i.note}`);
for (const p of problems) console.log("  MASALAH:", p);
if (problems.length) process.exit(1);
