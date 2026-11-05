#!/usr/bin/env node
// reply-draft.mjs — draf balasan komentar oleh Haiku (ADR-0006, D-022). HANYA MEMBUAT DRAF: tidak membuka browser, tidak mengirim apa pun.
// Urutan: baca comments.jsonl -> kode menyaring yang layak -> SATU panggilan Haiku untuk semua komentar layak -> gerbang kode memeriksa tiap draf
// -> simpan ke reply-drafts.jsonl (status "draf" atau "ditolak-gerbang"). Tidak ada komentar layak = tidak ada panggilan model (biaya 0).
// Panggilan model seringan mungkin: prompt sistem sendiri, tanpa alat/MCP/setelan (~1,6 ribu token, bukan ~43 ribu).
// Pemakaian: node scripts/engagement/reply-draft.mjs [--dry] [--max 5]
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGAGEMENT_DIR } from './store.mjs';
import { readComments } from './comments-store.mjs';
import { buildContentIndex } from './content-index.mjs';
import { SYSTEM_PROMPT, buildReplyPrompt, checkDraft, eligibleForDraft, openerOf, parseReplies, videoFacts, wantsPromo } from './reply-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DRAFT_FILE = path.join(ENGAGEMENT_DIR, 'reply-drafts.jsonl');
const CLAUDE = path.join(ROOT, 'tools', 'npm-global', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
const CWD = path.join(ROOT, 'workspace', 'haiku-cwd');
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

export function readDrafts(file = DRAFT_FILE) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch { /* lewati */ } }
  return out;
}

/** Satu panggilan Haiku (stdin = prompt). Mengembalikan { text, costUsd, tokens } atau melempar Error. */
export function callHaiku(prompt, { timeoutMs = 90_000 } = {}) {
  return new Promise((resolve, reject) => {
    mkdirSync(CWD, { recursive: true });
    const args = ['-p', '--model', 'haiku', '--effort', 'low', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', '', '--tools', '', '--system-prompt', SYSTEM_PROMPT, '--output-format', 'json'];
    const child = spawn(CLAUDE, args, { cwd: CWD, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = ''; let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Haiku melewati batas waktu')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(String(j.result ?? 'Haiku galat').slice(0, 200)));
        resolve({ text: String(j.result ?? ''), costUsd: j.total_cost_usd ?? null, tokens: (j.usage?.cache_creation_input_tokens ?? 0) + (j.usage?.input_tokens ?? 0) + (j.usage?.output_tokens ?? 0) });
      } catch { reject(new Error(`keluaran Haiku tidak terbaca: ${(err || out).slice(0, 200)}`)); }
    });
    child.stdin.end(Buffer.from(prompt, 'utf8'));
  });
}

/** Buat draf untuk komentar layak yang belum punya draf. call: injeksi untuk tes. */
export async function draftReplies({ dry = false, max = 5, call = callHaiku, commentFile, draftFile = DRAFT_FILE, index = buildContentIndex() } = {}) {
  const saved = readDrafts(draftFile);
  const have = new Set(saved.filter((d) => d.status !== 'ditolak-gerbang').map((d) => d.commentId));
  const recentOpeners = saved.filter((d) => d.status === 'draf' && d.draft).slice(-8).map((d) => openerOf(d.draft)); // variasi: pembuka 8 draf terakhir tidak boleh diulang
  const recentPromo = saved.filter((d) => d.status === 'draf').map((d) => /\b(follow|ikutin|ikuti)\b/i.test(d.draft ?? '')); // ajakan yang benar-benar dipakai: maks 1 dari 3 draf
  const skipped = []; const items = [];
  for (const row of readComments(commentFile)) {
    if (have.has(row.id)) continue;
    const e = eligibleForDraft(row);
    if (!e.ok) { skipped.push({ id: row.id, why: e.why }); continue; }
    if (items.length < max) { const promo = wantsPromo(row, recentPromo); if (promo) recentPromo.push(true); items.push({ row, facts: videoFacts(row, index), promo }); }
  }
  if (!items.length) return { called: false, drafts: [], skipped };
  const prompt = buildReplyPrompt(items, { avoidOpeners: recentOpeners });
  let r; try { r = await call(prompt); } catch (e) { if (!/batas waktu/.test(e.message)) throw e; r = await call(prompt); } // timeout sesekali: satu percobaan ulang
  const byId = new Map(parseReplies(r.text).map((x) => [x.id, x.reply]));
  const drafts = items.map(({ row, facts, promo }) => {
    const reply = byId.get(row.id) ?? null;
    const gate = reply ? checkDraft(reply, { row, facts, recentOpeners, promo }) : { ok: false, reasons: ['model tidak membalas komentar ini'] };
    return { commentId: row.id, content: row.content, platform: row.platform, nickname: row.nickname, comment: row.text, draft: reply, promoAllowed: promo, model: 'haiku', status: gate.ok ? 'draf' : 'ditolak-gerbang', reasons: gate.reasons, costUsd: r.costUsd, createdAt: new Date().toISOString() };
  });
  if (!dry) { mkdirSync(path.dirname(draftFile), { recursive: true }); appendFileSync(draftFile, drafts.map((d) => JSON.stringify(d)).join('\n') + '\n', 'utf8'); }
  return { called: true, drafts, skipped, costUsd: r.costUsd, tokens: r.tokens };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const i = a.indexOf('--max');
  try {
    const r = await draftReplies({ dry: a.includes('--dry'), max: i >= 0 ? Number(a[i + 1]) : 5 });
    log(r.called ? `Haiku dipanggil sekali: ${r.drafts.length} draf · ${r.tokens} token · $${r.costUsd}` : 'tidak ada komentar layak (tanpa panggilan model)');
    for (const s of r.skipped) log(`   lewati ${s.id}: ${s.why}`);
    for (const d of r.drafts) log(`   [${d.status}${d.promoAllowed ? ' · peluang follow' : ''}] ${d.nickname}: "${d.comment.slice(0, 70)}"\n      ⇒ ${d.draft ?? '(kosong)'}${d.reasons.length ? `\n      alasan ditolak: ${d.reasons.join('; ')}` : ''}`);
  } catch (e) { log(`gagal: ${e.message}`); process.exitCode = 2; }
}
