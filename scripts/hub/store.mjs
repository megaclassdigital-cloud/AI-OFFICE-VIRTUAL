// Penyimpanan Hub: dokumen JSON di SQLite (node:sqlite, tanpa dependensi, satu berkas). Bentuk dokumen = bentuk respons Paperclip,
// jadi pemanggil lama tidak berubah. Kecil dan sinkron: puluhan MB lebih ringan daripada Postgres Paperclip.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const uuid = () => randomUUID();

export function openStore(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -8000;
    CREATE TABLE IF NOT EXISTS doc (type TEXT NOT NULL, id TEXT NOT NULL, company TEXT, ref TEXT, json TEXT NOT NULL, updated TEXT, PRIMARY KEY (type, id));
    CREATE INDEX IF NOT EXISTS doc_company ON doc (type, company, updated);
    CREATE INDEX IF NOT EXISTS doc_ref ON doc (type, ref);
  `);
  const q = {
    put: db.prepare('INSERT INTO doc (type,id,company,ref,json,updated) VALUES (?,?,?,?,?,?) ON CONFLICT(type,id) DO UPDATE SET company=excluded.company, ref=excluded.ref, json=excluded.json, updated=excluded.updated'),
    get: db.prepare('SELECT json FROM doc WHERE type=? AND id=?'),
    del: db.prepare('DELETE FROM doc WHERE type=? AND id=?'),
    byCompany: db.prepare('SELECT json FROM doc WHERE type=? AND company=? ORDER BY updated DESC'),
    byCompanySince: db.prepare('SELECT json FROM doc WHERE type=? AND company=? AND updated>=? ORDER BY updated DESC'),
    byRef: db.prepare('SELECT json FROM doc WHERE type=? AND ref=? ORDER BY updated ASC'),
    all: db.prepare('SELECT json FROM doc WHERE type=? ORDER BY updated DESC'),
    count: db.prepare('SELECT COUNT(*) AS n FROM doc WHERE type=?'),
  };
  const parse = (r) => (r ? JSON.parse(r.json) : null);
  const api = {
    db,
    /** Simpan (upsert). `ref` = kunci tambahan (mis. issueId untuk komentar). */
    put(type, obj, ref = null) {
      if (!obj.id) obj.id = uuid();
      q.put.run(type, obj.id, obj.companyId ?? null, ref, JSON.stringify(obj), obj.updatedAt ?? obj.createdAt ?? new Date().toISOString());
      return obj;
    },
    get: (type, id) => parse(q.get.get(type, id)),
    del: (type, id) => q.del.run(type, id),
    list: (type, company = null, since = null) => (company ? (since ? q.byCompanySince.all(type, company, since) : q.byCompany.all(type, company)) : q.all.all(type)).map(parse),
    byRef: (type, ref) => q.byRef.all(type, ref).map(parse),
    count: (type) => q.count.get(type).n,
    close: () => db.close(),
  };
  return api;
}

/** Impor snapshot Paperclip (scripts/hub/snapshot-paperclip.mjs) ke store. Idempoten (upsert per id). */
export function importSnapshot(store, dir) {
  const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
  const stats = { companies: 0, agents: 0, issues: 0, comments: 0, projects: 0, runs: 0, approvals: 0 };
  const companies = rd('companies.json') ?? [];
  for (const c of companies) {
    store.put('company', c); stats.companies++;
    const k = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    for (const a of rd(`${k}.agents.json`) ?? []) { store.put('agent', a); stats.agents++; }
    const iss = rd(`${k}.issues.json`); for (const i of (iss?.issues ?? iss ?? [])) { store.put('issue', i); stats.issues++; }
    for (const p of rd(`${k}.projects.json`) ?? []) { store.put('project', p); stats.projects++; }
    const runs = rd(`${k}.runs.json`); for (const r of (runs?.runs ?? runs ?? [])) { store.put('run', r); stats.runs++; }
    for (const a of rd(`${k}.approvals.json`) ?? []) { store.put('approval', a); stats.approvals++; }
    const cm = rd(`${k}.comments.json`) ?? {};
    for (const [issueId, list] of Object.entries(cm)) for (const x of (Array.isArray(list) ? list : list.comments ?? [])) { store.put('comment', x, issueId); stats.comments++; }
  }
  return stats;
}
