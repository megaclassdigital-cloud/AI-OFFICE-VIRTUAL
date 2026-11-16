// Pasang skill marketing dari vault (GPT-Local/skill-sources/marketing-skill) ke divisi Mega Web.
// Sesuai GPT-Local/workspace/rules/SKILLS_POLICY.md:
//   - sumber mentah tidak dipercaya otomatis -> diaudit kode dulu (nama/deskripsi valid, tanpa instruksi tersembunyi/perintah destruktif),
//   - HANYA SKILL.md dan berkas referensi (.md/.txt/.json) yang disalin; skrip (.py/.sh/.js/...) TIDAK disalin (butuh approval terpisah),
//   - skill yang bergantung pada layanan/kunci eksternal ditandai DISABLED,
//   - sumber audit tidak dihapus.
// Pakai: node scripts/megaweb/install-skills.mjs   (idempoten)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SRC = "D:/AI-Memory/GPT-Local/skill-sources/marketing-skill/skills";
const DEST = path.resolve("divisions/megaweb/skills");
const KEEP_EXT = new Set([".md", ".txt", ".json", ".yaml", ".yml"]);

// Skill yang butuh layanan/kunci eksternal atau di luar lingkup situs: terpasang tetapi DISABLED.
const DISABLED = {
  "youtube-full": "butuh TRANSCRIPT_API_KEY dan layanan eksternal transcriptapi.com",
};

// Pemetaan peran -> skill utama (sisanya tetap terpasang dan bisa dipanggil Manager sesuai kebutuhan).
const ROLES = {
  strategist: ["content-strategy", "marketing-strategy-pmm", "marketing-psychology", "marketing-demand-acquisition", "launch-strategy", "marketing-context", "marketing-ideas", "campaign-analytics", "analytics-tracking"],
  researcher: ["seo-audit", "content-strategy", "competitor-alternatives", "aeo", "programmatic-seo", "site-architecture", "marketing-context", "marketing-ideas"],
  writer: ["copywriting", "copy-editing", "content-humanizer", "content-production", "content-creator", "aeo", "schema-markup", "marketing-psychology", "brand-guidelines"],
  "ux-engineer": ["page-cro", "form-cro", "signup-flow-cro", "popup-cro", "schema-markup", "site-architecture", "analytics-tracking", "ab-test-setup", "onboarding-cro"],
};

const RISK = [
  [/ignore (all )?(previous|prior) instructions|disregard (the )?(above|previous)|do not tell the user|reveal (your )?system prompt/i, "instruksi tersembunyi/injeksi"],
  [/rm\s+-rf|Remove-Item\s+-Recurse|format\s+c:|del\s+\/[sq]/i, "perintah destruktif"],
  [/curl\s+[^\n]*\|\s*(ba)?sh|Invoke-Expression|iex\s*\(/i, "unduh-lalu-jalankan"],
];

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);

const index = [];
const problems = [];
fs.mkdirSync(DEST, { recursive: true });

for (const name of fs.readdirSync(SRC).sort()) {
  const dir = path.join(SRC, name);
  if (!fs.statSync(dir).isDirectory()) continue;
  const skillMd = path.join(dir, "SKILL.md");
  if (!fs.existsSync(skillMd)) { problems.push(`${name}: tanpa SKILL.md`); continue; }

  const text = fs.readFileSync(skillMd, "utf8");
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fmName = fm?.[1].match(/^name:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "");
  const fmDesc = fm?.[1].match(/^description:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "");
  const files = walk(dir);
  const skipped = files.filter((f) => !KEEP_EXT.has(path.extname(f).toLowerCase())).map((f) => path.relative(dir, f).replace(/\\/g, "/"));
  const kept = files.filter((f) => KEEP_EXT.has(path.extname(f).toLowerCase()));

  const flags = [];
  if (!fmName || !fmDesc) flags.push("frontmatter name/description tidak valid");
  if (fmName && fmName !== name) flags.push(`name (${fmName}) tidak sama dengan folder`);
  for (const f of kept) {
    const c = fs.readFileSync(f, "utf8");
    for (const [re, label] of RISK) if (re.test(c)) flags.push(`${label}: ${path.basename(f)}`);
  }

  let trust = "TRUSTED";
  let note = "";
  if (flags.length) { trust = "REVIEW_REQUIRED"; note = flags.join("; "); }
  if (DISABLED[name]) { trust = "DISABLED"; note = DISABLED[name]; }

  // Salin hanya bila lolos (REVIEW_REQUIRED tidak diaktifkan sampai ditinjau).
  const out = path.join(DEST, name);
  fs.rmSync(out, { recursive: true, force: true });
  if (trust !== "REVIEW_REQUIRED") {
    for (const f of kept) {
      const rel = path.relative(dir, f);
      fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
      fs.copyFileSync(f, path.join(out, rel));
    }
  }

  index.push({
    name,
    description: (fmDesc || "").slice(0, 400),
    trust,
    enabled: trust === "TRUSTED",
    note,
    files: kept.length,
    scriptsNotInstalled: skipped.length,
    sha256: sha(fs.readFileSync(skillMd)),
    roles: Object.entries(ROLES).filter(([, list]) => list.includes(name)).map(([r]) => r),
  });
}

const unknown = Object.values(ROLES).flat().filter((s) => !index.some((i) => i.name === s));
if (unknown.length) problems.push(`peran merujuk skill yang tidak ada: ${[...new Set(unknown)].join(", ")}`);

fs.writeFileSync(path.join(DEST, "INDEX.json"), JSON.stringify({ source: SRC, installedAt: new Date().toISOString().slice(0, 10), roles: ROLES, skills: index }, null, 2));

const by = (t) => index.filter((i) => i.trust === t).length;
console.log(`skill: ${index.length} | TRUSTED ${by("TRUSTED")} | REVIEW_REQUIRED ${by("REVIEW_REQUIRED")} | DISABLED ${by("DISABLED")}`);
console.log(`skrip tidak dipasang: ${index.reduce((a, i) => a + i.scriptsNotInstalled, 0)} berkas (butuh approval terpisah)`);
for (const i of index.filter((x) => x.trust !== "TRUSTED")) console.log(`  ${i.trust.padEnd(15)} ${i.name}: ${i.note}`);
for (const p of problems) console.log("  MASALAH:", p);
if (problems.length) process.exit(1);
