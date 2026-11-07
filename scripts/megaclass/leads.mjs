// leads.mjs — buku lead Mega Class Digital (ADR-0007). KODE MURNI + JSONL kecil. Lead dicatat OWNER (dari chat WhatsApp); agent tidak membaca atau membalas WhatsApp.
// Catatan append-only di workspace/agent/megaclass/leads.jsonl; catatan terbaru per id yang berlaku.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertValid } from '../../schemas/validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MEGACLASS_DIR = process.env.AAO_MEGACLASS_DIR ? path.resolve(process.env.AAO_MEGACLASS_DIR) : path.join(ROOT, 'workspace', 'agent', 'megaclass');
export const LEADS_FILE = path.join(MEGACLASS_DIR, 'leads.jsonl');
export const CONTENT_CODE_RE = /\bMC-[0-9]{3,4}\b/;

/** Tautan WhatsApp dengan pesan awal berisi kode konten. phone: digit dengan kode negara tanpa +. Kode muncul di pesan supaya lead bisa dilacak. */
export function waLink({ phone, code, text = 'Halo Mega Class Digital, saya tertarik dari konten' }) {
  if (!/^[0-9]{9,15}$/.test(String(phone ?? ''))) throw new Error('nomor WhatsApp tidak valid (hanya digit dengan kode negara)');
  if (!/^MC-[0-9]{3,4}$/.test(String(code ?? ''))) throw new Error('kode konten tidak valid');
  return `https://wa.me/${phone}?text=${encodeURIComponent(`${text} [${code}]. Bisnis saya bergerak di bidang `)}`;
}

/** Ambil kode konten dari teks pesan WhatsApp pertama (bila ada). */
export const extractCode = (text) => (CONTENT_CODE_RE.exec(String(text ?? '')) ?? [null])[0];

export const leadId = ({ at, platform, content, note }) => createHash('sha1').update(`${at}|${platform}|${content ?? ''}|${note ?? ''}`).digest('hex').slice(0, 16);

export function readLeads(file = LEADS_FILE) {
  if (!existsSync(file)) return [];
  const m = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) { if (!line.trim()) continue; try { const r = JSON.parse(line); m.set(r.id, r); } catch { /* baris rusak: lewati */ } }
  return [...m.values()];
}

/** Catat lead baru (outcome "baru") atau ubah outcome lead yang ada (kirim id). Divalidasi skema. */
export function recordLead(input, { file = LEADS_FILE, now = new Date() } = {}) {
  const at = input.at ?? now.toISOString();
  const rec = { id: input.id ?? leadId({ at, platform: input.platform, content: input.content, note: input.note }), at, platform: input.platform, content: input.content ?? null, segment: input.segment ?? null, outcome: input.outcome ?? 'baru', note: input.note ?? '' };
  assertValid('megaclass-lead', rec);
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(rec) + '\n', 'utf8');
  return rec;
}

/** Ringkasan: jumlah lead per konten dan per segmen, serta per hasil. Lead "tidak-cocok" tidak dihitung sebagai lead untuk skor sel. */
export function summarizeLeads(leads) {
  const byContent = {}; const bySegment = {}; const byOutcome = {};
  for (const l of leads) {
    byOutcome[l.outcome] = (byOutcome[l.outcome] ?? 0) + 1;
    if (l.outcome === 'tidak-cocok') continue;
    if (l.content) byContent[l.content] = (byContent[l.content] ?? 0) + 1;
    if (l.segment) bySegment[l.segment] = (bySegment[l.segment] ?? 0) + 1;
  }
  return { total: leads.length, qualified: leads.filter((l) => l.outcome !== 'tidak-cocok').length, byContent, bySegment, byOutcome };
}
