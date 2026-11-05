#!/usr/bin/env node
// reply-draft.mjs — draf balasan komentar oleh Haiku (ADR-0006, D-022). HANYA MEMBUAT DRAF: tidak membuka browser, tidak mengirim apa pun.
// Urutan: baca comments.jsonl -> kode menyaring yang layak -> SATU panggilan Haiku untuk semua komentar layak (karakter dari berkas persona,
// lalu tiap komentar + JSON kontennya) -> gerbang kode memeriksa tiap draf -> simpan ke reply-drafts.jsonl.
// Tidak ada komentar layak = tidak ada panggilan model (biaya 0). Prompt sistem tetap identik antar panggilan supaya cache terpakai.
// Pemakaian: node scripts/engagement/reply-draft.mjs [--dry] [--max 5]
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGAGEMENT_DIR } from './store.mjs';
import { readComments } from './comments-store.mjs';
import { buildContentIndex, readContentJson } from './content-index.mjs';
import { buildReplyPrompt, buildSystemPrompt, checkDraft, compactBrief, eligibleForDraft, followCapReached, openerOf, parseReplies, videoFacts } from './reply-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DRAFT_FILE = path.join(ENGAGEMENT_DIR, 'reply-drafts.jsonl');
export const PERSONA_FILE = path.join(ROOT, 'divisions', 'edukasiai', 'sop', 'persona-balas-komentar.md');
const CLAUDE = path.join(ROOT, 'tools', 'npm-global', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
const CWD = path.join(ROOT, 'workspace', 'haiku-cwd');
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const FOLLOW_RX = /\b(follow|ikutin|ikuti)\b/i;

export function readDrafts(file = DRAFT_FILE) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch { /* lewati */ } }
  return out;
}

/** Teks persona (karakter) dari berkas yang bisa diedit owner. Berkas hilang = galat jelas (jangan diam-diam memakai karakter lain). */
export function loadPersona(file = PERSONA_FILE) {
  if (!existsSync(file)) throw new Error(`berkas persona tidak ditemukan: ${path.relative(ROOT, file)}`);
  // buang judul dan catatan pembuka berkas (untuk owner, bukan untuk model): prompt dimulai dari bagian "## Siapa kamu"
  return readFileSync(file, 'utf8').replace(/\r/g, '').replace(/^[\s\S]*?(?=\n## )/, '').trim();
}

/** Satu panggilan Haiku (stdin = prompt, system = prompt sistem). Mengembalikan { text, costUsd, tokens } atau melempar Error. */
export function callHaiku(prompt, { system, timeoutMs = 150_000 } = {}) { // latensi Haiku bervariasi 6 s sampai >100 s; ini tugas latar, bukan interaktif
  return new Promise((resolve, reject) => {
    mkdirSync(CWD, { recursive: true });
    const args = ['-p', '--model', 'haiku', '--effort', 'low', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', '', '--tools', '', '--system-prompt', system, '--output-format', 'json'];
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
        resolve({ text: String(j.result ?? ''), costUsd: j.total_cost_usd ?? null, tokens: (j.usage?.cache_creation_input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.input_tokens ?? 0) + (j.usage?.output_tokens ?? 0), cacheRead: j.usage?.cache_read_input_tokens ?? 0 });
      } catch { reject(new Error(`keluaran Haiku tidak terbaca: ${(err || out).slice(0, 200)}`)); }
    });
    child.stdin.end(Buffer.from(prompt, 'utf8'));
  });
}

/** Bahan fakta tiap komentar: JSON konten ringkas bila konten kita dikenali, kalau tidak caption video. */
function factsFor(row, index, briefOf) {
  return (row.content ? briefOf(row.content) : null) ?? videoFacts(row, index);
}

/** Buat draf untuk komentar layak yang belum punya draf. call/briefOf/persona: injeksi untuk tes. */
export async function draftReplies({ dry = false, max = 5, call = callHaiku, commentFile, draftFile = DRAFT_FILE, index = buildContentIndex(), briefOf = (c) => compactBrief(readContentJson(c)), persona } = {}) {
  const saved = readDrafts(draftFile);
  const have = new Set(saved.filter((d) => d.status !== 'ditolak-gerbang').map((d) => d.commentId));
  const kept = saved.filter((d) => d.status === 'draf' && d.draft);
  const recentOpeners = kept.slice(-8).map((d) => openerOf(d.draft)); // variasi: pembuka 8 draf terakhir tidak boleh diulang
  const recentFollow = kept.map((d) => d.follow === true || FOLLOW_RX.test(d.draft)); // batas ajakan follow: lihat FOLLOW_WINDOW/FOLLOW_MAX
  const skipped = []; const items = [];
  for (const row of readComments(commentFile)) {
    if (have.has(row.id)) continue;
    const e = eligibleForDraft(row);
    if (!e.ok) { skipped.push({ id: row.id, why: e.why }); continue; }
    if (items.length < max) items.push({ row, facts: factsFor(row, index, briefOf) });
  }
  if (!items.length) return { called: false, drafts: [], skipped };
  const system = buildSystemPrompt(persona ?? loadPersona());
  const prompt = buildReplyPrompt(items, { avoidOpeners: recentOpeners, followRecentlyUsed: followCapReached(recentFollow) });
  let r; try { r = await call(prompt, { system }); } catch (e) { if (!/batas waktu/.test(e.message)) throw e; r = await call(prompt, { system }); } // timeout sesekali: satu percobaan ulang
  const byId = new Map(parseReplies(r.text).map((x) => [x.id, x]));
  const drafts = [];
  for (const { row, facts } of items) {
    const m = byId.get(row.id) ?? null;
    const gate = m ? checkDraft(m.reply, { row, facts, recentOpeners, recentFollow, tone: m.tone }) : { ok: false, reasons: ['model tidak membalas komentar ini'] };
    const follow = Boolean(m?.reply) && FOLLOW_RX.test(m.reply);
    const status = !gate.ok ? 'ditolak-gerbang' : gate.skipped ? 'lewati' : 'draf';
    if (status === 'draf') { recentFollow.push(follow); recentOpeners.push(openerOf(m.reply)); } // konsisten di dalam satu batch
    drafts.push({ commentId: row.id, content: row.content, platform: row.platform, nickname: row.nickname, kind: row.kind, comment: row.text, draft: m?.reply ?? null, tone: m?.tone ?? null, follow, model: 'haiku', status, reasons: gate.reasons, costUsd: r.costUsd, createdAt: new Date().toISOString() });
  }
  if (!dry) { mkdirSync(path.dirname(draftFile), { recursive: true }); appendFileSync(draftFile, drafts.map((d) => JSON.stringify(d)).join('\n') + '\n', 'utf8'); }
  return { called: true, drafts, skipped, costUsd: r.costUsd, tokens: r.tokens, cacheRead: r.cacheRead };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const i = a.indexOf('--max');
  try {
    const r = await draftReplies({ dry: a.includes('--dry'), max: i >= 0 ? Number(a[i + 1]) : 5 });
    log(r.called ? `Haiku dipanggil sekali: ${r.drafts.length} draf · ${r.tokens} token (cache terbaca ${r.cacheRead ?? 0}) · $${r.costUsd}` : 'tidak ada komentar layak (tanpa panggilan model)');
    for (const s of r.skipped) log(`   lewati ${s.id}: ${s.why}`);
    for (const d of r.drafts) log(`   [${d.status}${d.tone ? ' · ' + d.tone : ''}${d.follow ? ' · +follow' : ''}] ${d.nickname} (${d.kind}): "${d.comment.slice(0, 70)}"\n      ⇒ ${d.draft === '' ? '(dilewati oleh model)' : (d.draft ?? '(kosong)')}${d.reasons.length ? `\n      alasan ditolak: ${d.reasons.join('; ')}` : ''}`);
  } catch (e) { log(`gagal: ${e.message}`); process.exitCode = 2; }
}
