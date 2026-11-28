// failure-log.mjs — catatan kegagalan agen Mega Class (20 Nov 2026, permintaan owner: kegagalan harus tercatat dan dipelajari agen).
// Tiap penolakan KODE atas keluaran agen (brief/storyboard/desain/QA) dicatat ke failure-log.jsonl, lalu diringkas menjadi
// reports/megaclass/KEGAGALAN-AGEN.md (pola berulang teratas). Agen diwajibkan membaca ringkasan itu sebelum menulis (stageDescription).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Normalisasi galat jadi pola: angka, id, dan kutipan diganti supaya galat serupa dihitung satu. */
export function patternOf(msg) {
  return String(msg ?? '')
    .replace(/MC-\d+/g, 'MC-#').replace(/"[^"]{0,80}"/g, '"…"').replace(/\d+([.,]\d+)?/g, '#')
    .replace(/^(slide|adegan|story\[#\]|story|hook|design\.[a-z]+|narasi)\s*#?:?\s*/i, '')
    .replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** Ringkasan Markdown: pola teratas per tahap, jumlah, terakhir terlihat, contoh. entries: [{at,id,stage,agent,errors[]}] */
export function digest(entries, { top = 12, now = Date.now() } = {}) {
  const by = new Map();
  for (const e of entries) for (const err of e.errors ?? []) {
    const k = `${e.stage}|${patternOf(err)}`; const cur = by.get(k) ?? { stage: e.stage, agent: e.agent, pattern: patternOf(err), n: 0, last: 0, ex: err, ids: new Set() };
    cur.n += 1; cur.last = Math.max(cur.last, e.at ?? 0); cur.ids.add(e.id); by.set(k, cur);
  }
  const rows = [...by.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, top);
  const lines = ['# Kegagalan agen Mega Class (otomatis, dari penolakan kode)', '', `Diperbarui: ${new Date(now).toISOString()} · ${entries.length} penolakan tercatat.`, '',
    'BACA sebelum menulis. Tiap baris = kesalahan yang BERULANG; jangan mengulanginya. Rincian aturan: skill `pelajaran-kegagalan` dan `bahasa-audiens`.', ''];
  if (!rows.length) lines.push('_Belum ada penolakan tercatat._');
  else { lines.push('| Tahap | Pola kesalahan | Kali | Konten | Contoh |', '|---|---|---|---|---|'); for (const r of rows) lines.push(`| ${r.stage} | ${r.pattern.replace(/\|/g, '/')} | ${r.n} | ${[...r.ids].slice(0, 4).join(', ')} | ${String(r.ex).replace(/\|/g, '/').slice(0, 110)} |`); }
  return lines.join('\n') + '\n';
}

const seen = new Set();
/** Catat satu penolakan (dedupe per berkas+isi galat) dan segarkan ringkasan. Gagal menulis tidak boleh mengganggu pipeline. */
export function logFailure({ dir, reportFile, id, stage, agent, errors, nowMs = Date.now(), fileStamp = 0 }) {
  try {
    const key = `${id}|${stage}|${fileStamp}|${(errors ?? []).join('¦').slice(0, 300)}`;
    if (seen.has(key) || !(errors ?? []).length) return false; seen.add(key);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'failure-log.jsonl');
    appendFileSync(file, JSON.stringify({ at: nowMs, id, stage, agent, errors: errors.slice(0, 12) }) + '\n');
    const entries = readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-600).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    mkdirSync(path.dirname(reportFile), { recursive: true });
    writeFileSync(reportFile, digest(entries, { now: nowMs }));
    return true;
  } catch { return false; }
}

export const readDigestExists = (reportFile) => existsSync(reportFile);
