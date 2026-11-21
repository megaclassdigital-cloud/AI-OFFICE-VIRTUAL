// coldreach-report.mjs — laporan malam cold reach (dibuat KODE dari ledger). Dipanggil orkestrator Marketing sekali per malam setelah jam nightlyReportAt.
// Tulis: reports/marketing/laporan-malam-YYYY-MM-DD.md dan ringkasan ke catatan harian vault. Pakai: node scripts/marketing/coldreach-report.mjs [--force]
import fs from 'node:fs';
import path from 'node:path';
import { dailyCap, dayKey, readEntries, renderNightlyReport, summarize } from './coldreach-core.mjs';
import { summarizeEmail, renderEmailSection } from './email-report.mjs';
import { effectiveCap } from './email-core.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
export const LEDGER = path.join(ROOT, 'workspace/marketing/coldreach/ledger.jsonl');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'divisions/marketing/coldreach.json'), 'utf8'));

export function writeReport(now = Date.now()) {
  const key = dayKey(now, cfg.timezoneOffsetMinutes);
  const s = summarize(readEntries(LEDGER), key, cfg.timezoneOffsetMinutes);
  let text = renderNightlyReport(s, { cap: dailyCap(cfg, now) });
  try { // bagian email: terkirim, gagal + alasan, per pasar, umpan balik balasan
    const ED = path.join(ROOT, 'workspace/marketing/email'); const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } }; const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
    const st = rj(path.join(ED, 'state.json'), {}); const settings = rj(path.join(ROOT, 'workspace/marketing/outreach-settings.json'), null);
    text += renderEmailSection(summarizeEmail(rl(path.join(ED, 'ledger.jsonl')), rl(path.join(ED, 'queue.jsonl')), key, { cap: effectiveCap({ startDate: st.startDate, nowMs: now, settings, state: st.health }) }));
  } catch { /* bagian email opsional */ }
  const out = path.join(ROOT, 'reports/marketing', `laporan-malam-${key}.md`);
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, text + '\n');
  try {
    const daily = path.join('D:/AI-Memory/GPT-Local/memory-vault/daily', `${key}.md`);
    if (fs.existsSync(path.dirname(daily))) fs.appendFileSync(daily, `\n- Marketing cold reach ${key}: riset ${s.today.research}, terkirim ${s.today.sent}, balasan ${s.today.reply}, panas ${s.today.hot} (kumulatif ${s.hotOfSent}% dari terkirim). Laporan: reports/marketing/laporan-malam-${key}.md\n`);
  } catch { /* catatan vault opsional */ }
  return { out, key, summary: s };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) console.log(JSON.stringify(writeReport(), null, 1).slice(0, 600));
