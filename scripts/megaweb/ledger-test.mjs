// Uji batas izin buku besar (ops_* dan leads): anon, agen (login nyata), admin (simulasi klaim JWT di DB, di-rollback).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const { createClient } = createRequire("D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json")("@supabase/supabase-js");
const mk = () => createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log((ok ? "OK   " : "GAGAL").padEnd(6), name.padEnd(64), extra); };
const denied = (r) => !!r.error || (Array.isArray(r.data) && r.data.length === 0);

// ---- anon
const anon = mk();
check("anon TIDAK boleh baca ops_events", denied(await anon.from("ops_events").select("id")));
check("anon TIDAK boleh baca leads", denied(await anon.from("leads").select("id")));
check("anon TIDAK boleh insert leads", !!(await anon.from("leads").insert([{ source: "form", name: "x" }])).error);
check("anon TIDAK boleh baca leads_agent", denied(await anon.from("leads_agent").select("id")));
check("anon TIDAK boleh insert ops_events", !!(await anon.from("ops_events").insert([{ agent_id: "x", division: "x", kind: "alert", summary: "x" }])).error);

// ---- agen
const ag = mk();
const login = await ag.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD });
check("agen login", !login.error);
const RUN = "ledger-test";
const up = await ag.from("ops_agents").upsert([{ id: "test.agent", division: "test", name: "Uji", role: "uji", kind: "code", runtime: "cloud", status: "working", current_task: RUN }]);
check("agen BOLEH lapor status (upsert ops_agents)", !up.error, up.error?.message.slice(0, 40) || "");
const ev = await ag.from("ops_events").insert([{ agent_id: "test.agent", division: "test", kind: "insight", summary: RUN, ref: RUN }]);
check("agen BOLEH tulis peristiwa", !ev.error, ev.error?.message.slice(0, 40) || "");
const rd = await ag.from("ops_events").select("id").eq("ref", RUN);
check("agen BOLEH baca peristiwa (sadar sesama)", !rd.error && rd.data.length === 1);
check("agen TIDAK boleh hapus peristiwa", denied(await ag.from("ops_events").delete().eq("ref", RUN).select("id")));
check("agen TIDAK boleh ubah peristiwa", denied(await ag.from("ops_events").update({ summary: "DIRETAS" }).eq("ref", RUN).select("id")));
check("agen TIDAK boleh membuat perintah", !!(await ag.from("ops_commands").insert([{ target: "megaweb", kind: "x" }])).error);
check("agen TIDAK boleh menulis visi (charter)", !!(await ag.from("ops_charter").insert([{ division: "test", version: 1, vision: "x", approved_by: "agen" }])).error);
check("agen TIDAK boleh baca leads mentah (kontak/pesan)", denied(await ag.from("leads").select("id")));
const la = await ag.from("leads_agent").select("id");
check("agen BOLEH baca leads_agent (tanpa PII)", !la.error);
check("agen TIDAK boleh insert leads", !!(await ag.from("leads").insert([{ source: "form" }])).error);

// ---- admin (simulasi) + kontrol kolom view
const db = new pg.Client({ connectionString: env.MEGAWEB_DB_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
try {
  await db.query("begin");
  await db.query("set local role authenticated");
  await db.query(`set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}'`);
  await db.query("insert into public.ops_commands (target, kind, payload) values ('megaweb','tes','{}')");
  await db.query("insert into public.ops_charter (division, version, vision, approved_by) values ('test',1,'visi uji','farrel')");
  await db.query("insert into public.leads (source, name, contact, message) values ('form','Budi','0812','halo')");
  const l = await db.query("select count(*) n from public.leads");
  const c = await db.query("select count(*) n from public.ops_commands where kind='tes'");
  check("admin BOLEH tulis commands, charter, leads dan membacanya", Number(l.rows[0].n) >= 1 && Number(c.rows[0].n) === 1);
  const cols = await db.query("select * from public.leads_agent limit 1");
  check("leads_agent tidak memuat name/contact/message", !["name", "contact", "message"].some((k) => cols.fields.some((f) => f.name === k)));
  await db.query("rollback");
} catch (e) { await db.query("rollback").catch(() => {}); check("blok admin (simulasi)", false, e.message.slice(0, 80)); }

// bersihkan baris uji agen
await db.query("delete from public.ops_events where ref = $1", [RUN]);
await db.query("delete from public.ops_agents where id = 'test.agent'");
await db.end();
console.log(results.every(Boolean) ? "SEMUA UJI LULUS" : "ADA UJI GAGAL");
process.exit(results.every(Boolean) ? 0 : 2);
