#!/usr/bin/env node
// i18n-audit.mjs — audit cakupan terjemahan situs (BACA-SAJA): string t("id","teks Indonesia") yang tidak ada di EN_DICTIONARY,
// halaman tanpa metadata EN, dan apakah ada hreflang/alternates. Hasil: workspace/marketing/seo/i18n-audit.json
import fs from 'node:fs';
import path from 'node:path';

const SITE = 'D:/Website Megaclass/Mega-Class-Digital-Legacy';
const OUT = path.resolve(import.meta.dirname, '../../workspace/marketing/seo/i18n-audit.json');

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git', 'admin'].includes(e.name)) continue;
    const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, acc); else if (/\.(js|jsx)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
/** Murni: ambil argumen string literal kedua dari pemanggilan t("id", "fallback"). */
export function extractT(src) {
  const out = []; const re = /\bt\(\s*(['"`])((?:\\.|(?!\1).)*)\1\s*,\s*(['"`])((?:\\.|(?!\3).)*?)\3\s*[,)]/gs;
  for (const m of src.matchAll(re)) out.push(m[4].replace(/\\n/g, '\n').replace(/\\(['"`])/g, '$1'));
  return out;
}
export function dictKeys(src) { const keys = new Set(); for (const m of src.matchAll(/^\s*(["'`])((?:\\.|(?!\1).)+)\1\s*:/gm)) keys.add(m[2].replace(/\\(['"`])/g, '$1')); return keys; }

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const dict = dictKeys(fs.readFileSync(path.join(SITE, 'lib/enDictionary.js'), 'utf8'));
  const missing = {}; let total = 0;
  for (const f of [...walk(path.join(SITE, 'app')), ...walk(path.join(SITE, 'components'))]) {
    const src = fs.readFileSync(f, 'utf8');
    for (const s of extractT(src)) { total++; if (!dict.has(s)) (missing[path.relative(SITE, f).replace(/\\/g, '/')] ??= []).push(s.slice(0, 90)); }
  }
  const layout = fs.readFileSync(path.join(SITE, 'app/layout.js'), 'utf8');
  const res = { at: new Date().toISOString(), totalT: total, dictSize: dict.size, tanpaKamus: Object.values(missing).reduce((a, b) => a + b.length, 0), perFile: missing, hreflang: /hreflang|alternates\s*:\s*\{[^}]*languages/s.test(layout + fs.readdirSync(path.join(SITE, 'app')).join(' ')), htmlLangStatis: /<html[^>]*lang="id"/.test(layout) };
  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ ...res, perFile: Object.fromEntries(Object.entries(missing).map(([k, v]) => [k, v.length])) }, null, 1));
}
