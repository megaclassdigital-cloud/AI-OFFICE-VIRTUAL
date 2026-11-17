// Arahan owner (tabel marketing_guidelines di Supabase situs). Dibaca dan ditafsirkan lewat AKUN AGEN (RLS): agen hanya melihat
// arahan yang menunggu tafsiran dan yang sudah dikonfirmasi+aktif, dan hanya bisa menyimpan tafsiran lewat fungsi ai_interpret_guideline.
// Semua fungsi tahan galat: bila database tak terjangkau, penggerak tetap jalan tanpa arahan baru (mengembalikan []/false).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '../..');
let client = null;
let loggedIn = 0;

async function sb() {
  if (client && Date.now() - loggedIn < 40 * 60_000) return client;
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const require = createRequire('D:/Website Megaclass/Mega-Class-Digital-Legacy/package.json');
  const { createClient } = require('@supabase/supabase-js');
  const s = createClient(env.MEGAWEB_SUPABASE_URL, env.MEGAWEB_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await s.auth.signInWithPassword({ email: env.MEGAWEB_AGENT_EMAIL, password: env.MEGAWEB_AGENT_PASSWORD });
  if (r.error) throw new Error('login agen gagal: ' + r.error.message);
  client = s; loggedIn = Date.now();
  return s;
}

export async function readGuidelines() {
  try {
    const s = await sb();
    const { data, error } = await s.from('marketing_guidelines').select('id,kind,body,raw_text,scope,active,status,ai_summary,created_at').order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const pend = rows.filter((r) => r.status === 'pending').map((r) => r.id);
    if (pend.length) {
      const m = await s.from('marketing_guideline_messages').select('guideline_id,role,content,created_at').in('guideline_id', pend).order('created_at', { ascending: true });
      if (!m.error) for (const r of rows) r.thread = (m.data ?? []).filter((x) => x.guideline_id === r.id);
    }
    return rows;
  } catch { client = null; return []; }
}

export async function saveInterpretation({ id, kind, scope, summary }) {
  try {
    const s = await sb();
    const { data, error } = await s.rpc('ai_interpret_guideline', { p_id: id, p_kind: kind, p_scope: scope, p_summary: summary });
    if (error) throw new Error(error.message);
    return data === true;
  } catch { client = null; return false; }
}

export async function saveReply({ id, content, kind = null, scope = null, summary = null }) {
  try {
    const s = await sb();
    const { data, error } = await s.rpc('ai_reply_guideline', { p_id: id, p_content: content, p_kind: kind, p_scope: scope, p_summary: summary });
    if (error) throw new Error(error.message);
    return data === true;
  } catch { client = null; return false; }
}
