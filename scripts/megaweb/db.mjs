// Alat database Supabase untuk Mega Web. Kredensial dari .env (MEGAWEB_DB_URL), tidak pernah dicetak.
//   node scripts/megaweb/db.mjs ping
//   node scripts/megaweb/db.mjs backup
//   node scripts/megaweb/db.mjs users
//   node scripts/megaweb/db.mjs inspect
//   node scripts/megaweb/db.mjs section <1|2|3|4> [--email=alamat@admin] [--file=path.sql]
// Tiap bagian dijalankan dalam SATU transaksi: gagal = rollback penuh.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SQL_FILE = "D:/Website Megaclass/Mega-Class-Digital-Legacy/supabase/seo-agent.sql";

function loadEnv() {
  const p = path.join(ROOT, ".env");
  const env = {};
  if (fs.existsSync(p)) for (const l of fs.readFileSync(p, "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2]; }
  return env;
}

async function connect() {
  const url = loadEnv().MEGAWEB_DB_URL;
  if (!url) throw new Error("MEGAWEB_DB_URL tidak ada di .env");
  const candidates = [url];
  // Cadangan: bila password terlanjur tertulis dengan tanda kurung placeholder.
  const m = url.match(/^(postgresql:\/\/[^:]+:)([^@]+)(@.*)$/);
  if (m && !m[2].startsWith("[")) candidates.push(`${m[1]}[${m[2]}]${m[3]}`);
  let lastErr;
  for (const u of candidates) {
    const client = new pg.Client({ connectionString: u, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000 });
    try { await client.connect(); return client; } catch (e) { lastErr = e; try { await client.end(); } catch {} }
  }
  throw new Error("Gagal konek: " + String(lastErr.message).replace(/:[^:@/]+@/g, ":***@"));
}

function sections(sql) {
  const re = /-- =+\r?\n-- BAGIAN (\d+)\./g;
  const marks = [...sql.matchAll(re)].map((m) => ({ n: Number(m[1]), i: m.index }));
  return Object.fromEntries(marks.map((m, k) => [m.n, sql.slice(m.i, k + 1 < marks.length ? marks[k + 1].i : sql.length)]));
}

const [cmd, arg] = process.argv.slice(2);
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")));
const db = await connect();
try {
  if (cmd === "ping") {
    const r = await db.query("select current_user, current_database(), version()");
    console.log(r.rows[0].current_user, "|", r.rows[0].current_database, "|", r.rows[0].version.split(" ").slice(0, 2).join(" "));
  } else if (cmd === "backup") {
    const dir = path.join(ROOT, "workspace/backups", "supabase-" + new Date().toISOString().replace(/[:.]/g, "-"));
    fs.mkdirSync(dir, { recursive: true });
    for (const t of ["articles", "portfolios", "article_categories"]) {
      try { const r = await db.query(`select * from public.${t}`); fs.writeFileSync(path.join(dir, `${t}.json`), JSON.stringify(r.rows, null, 2)); console.log(t.padEnd(20), r.rowCount, "baris"); }
      catch (e) { console.log(t.padEnd(20), "dilewati:", e.message.split("\n")[0]); }
    }
    const pol = await db.query("select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname='public' order by 1,2");
    fs.writeFileSync(path.join(dir, "policies.json"), JSON.stringify(pol.rows, null, 2));
    console.log("policies".padEnd(20), pol.rowCount, "kebijakan");
    console.log("cadangan di:", dir);
  } else if (cmd === "users") {
    const r = await db.query("select email, raw_app_meta_data->>'role' as role, last_sign_in_at from auth.users order by created_at");
    console.table(r.rows);
  } else if (cmd === "run") {
    if (!arg) throw new Error("pakai: run <berkas.sql>");
    const body = fs.readFileSync(arg, "utf8");
    await db.query("begin");
    try { await db.query(body); await db.query("commit"); console.log(`${path.basename(arg)}: BERHASIL (commit)`); }
    catch (e) { await db.query("rollback"); throw new Error(`${path.basename(arg)} GAGAL, rollback: ${e.message}`); }
  } else if (cmd === "role") {
    const [, email, role] = process.argv.slice(2);
    if (!["admin", "agent"].includes(role)) throw new Error("pakai: role <email> <admin|agent>");
    const r = await db.query(`update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || jsonb_build_object('role', $2::text) where email = $1 returning email`, [email, role]);
    console.log(r.rowCount ? `peran ${role} diberikan ke ${r.rows[0].email}` : "user tidak ditemukan (buat dulu di Authentication > Users)");
  } else if (cmd === "inspect") {
    const cols = await db.query("select column_name, data_type from information_schema.columns where table_schema='public' and table_name='articles' order by ordinal_position");
    console.log("kolom articles:", cols.rows.map((c) => c.column_name).join(", "));
    const rls = await db.query("select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' order by 1");
    console.log("RLS aktif:", rls.rows.map((r) => `${r.relname}=${r.relrowsecurity ? "ya" : "TIDAK"}`).join(", "));
    const pol = await db.query("select tablename, policyname, cmd, roles::text, qual from pg_policies where schemaname='public' order by 1,2");
    console.table(pol.rows);
  } else if (cmd === "section") {
    const sql = fs.readFileSync(flags.file || SQL_FILE, "utf8");
    let body = sections(sql)[Number(arg)];
    if (!body) throw new Error(`Bagian ${arg} tidak ditemukan`);
    if (flags.email) body = body.replace(/GANTI-DENGAN-EMAIL-ADMIN-ANDA/g, flags.email.replace(/'/g, "''"));
    if (/GANTI-DENGAN/.test(body.replace(/^--.*$/gm, ""))) throw new Error("Masih ada placeholder GANTI-DENGAN... (pakai --email=)");
    await db.query("begin");
    try { await db.query(body); await db.query("commit"); console.log(`Bagian ${arg}: BERHASIL (commit)`); }
    catch (e) { await db.query("rollback"); throw new Error(`Bagian ${arg} GAGAL, rollback: ${e.message}`); }
  } else {
    console.log("perintah: ping | backup | users | inspect | section <n>");
  }
} finally {
  await db.end();
}
