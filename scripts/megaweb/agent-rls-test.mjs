// Uji batas izin akun agen di Supabase (login sungguhan). Baris uji dibersihkan lewat koneksi DB admin.
// Pakai: node scripts/megaweb/agent-rls-test.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "../..");
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const require = createRequire("D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json");
const { createClient } = require("@supabase/supabase-js");

const s = createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const login = await s.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD });
if (login.error) { console.log("LOGIN GAGAL:", login.error.message); process.exit(1); }
const role = login.data.user.app_metadata?.role;
console.log("login agen: ok | peran di token:", role);

const RUN = "rls-test";
const base = { title: "Uji RLS agen", content: "uji", ai_generated: true, agent_run_id: RUN };
const results = [];
const check = (name, expectOk, r, rows) => {
  const ok = expectOk ? !r.error && (rows == null || rows > 0) : !!r.error || rows === 0;
  results.push(ok);
  console.log((ok ? "OK   " : "GAGAL").padEnd(6), name.padEnd(58), r.error ? "ditolak: " + r.error.message.slice(0, 40) : `baris=${rows ?? "-"}`);
};

const a = await s.from("articles").insert([{ ...base, slug: "uji-rls-agen-1", status: "review" }]).select("id");
check("agen BOLEH insert draft/review", true, a, a.data?.length);
const id = a.data?.[0]?.id;

check("agen TIDAK boleh insert status published", false, await s.from("articles").insert([{ ...base, slug: "uji-rls-agen-2", status: "published" }]));
check("agen TIDAK boleh insert tanpa ai_generated", false, await s.from("articles").insert([{ ...base, ai_generated: false, slug: "uji-rls-agen-3", status: "review" }]));

const own = await s.from("articles").update({ title: "Uji RLS agen (diubah)" }).eq("id", id).select("id");
check("agen BOLEH ubah draft miliknya", true, own, own.data?.length);

const pub = await s.from("articles").update({ status: "published" }).eq("id", id).select("id");
check("agen TIDAK boleh menerbitkan draft", false, pub, pub.data?.length);

const human = await s.from("articles").update({ title: "DIRETAS" }).eq("is_published", true).select("id");
check("agen TIDAK boleh ubah artikel terbit/manusia", false, human, human.data?.length);

const del = await s.from("articles").delete().eq("id", id).select("id");
check("agen TIDAK boleh menghapus", false, del, del.data?.length);

const rd = await s.from("articles").select("id", { count: "exact", head: true });
check("agen BOLEH baca semua artikel (cek duplikasi)", true, rd);

const tq = await s.from("topic_queue").insert([{ keyword: "__rls_test__" }]).select("id");
check("agen BOLEH tulis antrean topik", true, tq, tq.data?.length);
const pr = await s.from("portfolios").insert([{ judul_proyek: "uji" }]);
check("agen TIDAK boleh tulis portfolio", false, pr);

// Bersihkan baris uji lewat koneksi admin.
const db = new pg.Client({ connectionString: env.MEGAWEB_DB_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const c1 = await db.query("delete from public.articles where agent_run_id = $1 or slug like 'uji-rls-agen-%'", [RUN]);
const c2 = await db.query("delete from public.topic_queue where keyword = '__rls_test__'");
const left = await db.query("select count(*) n, bool_or(title = 'DIRETAS') hacked from public.articles");
await db.end();
console.log(`dibersihkan: ${c1.rowCount} artikel uji, ${c2.rowCount} topik uji | artikel tersisa: ${left.rows[0].n}, tercemar: ${left.rows[0].hacked}`);
console.log(results.every(Boolean) ? "SEMUA UJI LULUS" : "ADA UJI GAGAL");
process.exit(results.every(Boolean) ? 0 : 2);
