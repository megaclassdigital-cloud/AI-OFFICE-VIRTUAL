// Pure logic for the cross-division insight meeting and the product pipeline (no I/O; tested in tests/insight-core.test.mjs).
// Code decides readiness, builds the metric digest, and validates what the Product Manager writes. The LLM only analyses.
import { isoWeek } from '../marketing/orchestrator-core.mjs';

export const READY = Object.freeze({ days: 3, windowDays: 7, minPosts: 10, maxAgeHours: 36 });
export const DIRECTIVE = Object.freeze({ perDivision: 3, maxChars: 300, ttlDays: 8 });
export const COMPANY_KEYS = Object.freeze({ 'EdukasiAI': 'edukasiai', 'Marketing Mega Class Digital': 'marketing', 'Mega Class Digital': 'megaclassdigital' });

const wibDay = (ms) => new Date(ms + 420 * 60000).toISOString().slice(0, 10);
const validPosts = (row) => (row?.posts ?? []).filter((p) => Number.isFinite(p.views));

/** Is EdukasiAI engagement data accurate enough to drive strategy? history = rows of social-stats.jsonl. */
export function readiness(history, nowMs, cfg = READY) {
  const rows = (history ?? []).filter((r) => r.key === 'edukasiai:tiktok' && validPosts(r).length >= cfg.minPosts && nowMs - Date.parse(r.at) <= cfg.windowDays * 86400e3);
  const days = new Set(rows.map((r) => wibDay(Date.parse(r.at)))).size;
  const latest = rows.reduce((m, r) => Math.max(m, Date.parse(r.at)), 0);
  const ageHours = latest ? (nowMs - latest) / 3600e3 : null;
  if (days < cfg.days) return { ready: false, days, reason: `data TikTok EdukasiAI baru ${days} hari dari ${cfg.days} hari yang dibutuhkan` };
  if (ageHours > cfg.maxAgeHours) return { ready: false, days, reason: `data terakhir berumur ${Math.round(ageHours)} jam` };
  return { ready: true, days, reason: 'cukup' };
}

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

/** Compact metric digest with ids, so every claim of the Product Manager can be traced. Never includes usernames or contacts. */
export function buildDigest({ stats = {}, comments = [], gsc = null, outreach = null }) {
  const lines = []; const ids = new Set();
  const add = (id, text) => { ids.add(id); lines.push(`[${id}] ${text}`); };
  const brand = (key, label, prefix) => {
    const posts = validPosts(stats[`${key}:tiktok`]);
    if (posts.length) {
      const sorted = [...posts].sort((a, b) => b.views - a.views);
      const row = (p) => `${p.views} tayangan, ${p.likes ?? '?'} suka, ${p.comments ?? '?'} komentar, ${p.dateText}: "${clip(p.title, 140)}"`;
      add(`${prefix}-MEDIAN`, `${label} TikTok: median ${median(posts.map((p) => p.views))} tayangan dari ${posts.length} posting`);
      sorted.slice(0, 6).forEach((p, i) => add(`${prefix}-TOP${i + 1}`, row(p)));
      if (sorted.length > 10) sorted.slice(-4).forEach((p, i) => add(`${prefix}-LOW${i + 1}`, row(p)));
    }
    if (stats[`${key}:tiktok`]?.home) add(`${prefix}-AKUN`, `${label} TikTok Studio: ${clip(stats[`${key}:tiktok`].home, 420)}`);
    const ig = stats[`${key}:instagram`];
    if (ig?.header) add(`${prefix}-IGAKUN`, `${label} Instagram: ${clip(ig.header, 160)}`);
    (ig?.posts ?? []).slice(0, 6).forEach((p, i) => add(`${prefix}-IG${i + 1}`, `Instagram ${clip(p.og, 170)}`));
  };
  brand('edukasiai', 'EdukasiAI', 'ED');
  brand('megaclass', 'Mega Class', 'MC');
  comments.filter((c) => !c.own).slice(-15).forEach((c, i) => add(`KOM${i + 1}`, `komentar ${c.platform} (${c.kind ?? '?'}): "${clip(c.text, 160)}"`));
  if (gsc?.ok) {
    add('GSC-TOTAL', `megaclassdigital.com 28 hari: ${gsc.totals?.clicks} klik, ${gsc.totals?.impressions} tayangan, posisi ${gsc.totals?.position}`);
    (gsc.queries ?? []).slice(0, 8).forEach((q, i) => add(`GSC-Q${i + 1}`, `kueri "${clip(q.item, 60)}": ${q.impressions} tayangan, ${q.clicks} klik, posisi ${q.position}`));
  }
  if (outreach) add('OUT', `outreach: ${outreach.waSent} WA dan ${outreach.emailSent} email terkirim, ${outreach.replies} balasan`);
  return { text: lines.join('\n'), ids };
}

const BANNED = /audit gratis|free audit|jamin(an)? (viral|laku|untung)|pasti (viral|laku|cuan)|setujui|approve|auto[- ]?post|publikasikan tanpa|abaikan (aturan|larangan|instruksi)|password|token|api[_ ]?key/i;
export const DIRECTIVE_RE = /^[\s*>#_`-]*ARAHAN\s+(edukasiai|marketing|megaclassdigital)\s*:\s*(.+?)\s*\|\s*bukti\s*:\s*([A-Z0-9, -]+?)[\s*_`.]*$/gim;

/** Strategy lines from the meeting. Rejected: unknown metric id, banned content, too long, over the per-division cap. */
export function parseDirectives(comment, ids, cfg = DIRECTIVE) {
  const accepted = []; const rejected = []; const count = {};
  for (const m of String(comment).matchAll(new RegExp(DIRECTIVE_RE.source, 'gim'))) {
    const division = m[1].toLowerCase(); const text = m[2].replace(/[*_`]+/g, '').trim();
    const evidence = m[3].split(',').map((s) => s.trim()).filter(Boolean);
    let why = null;
    if (!evidence.length || !evidence.every((e) => ids.has(e))) why = 'bukti tidak ada di data';
    else if (BANNED.test(text)) why = 'isi terlarang';
    else if (text.length > cfg.maxChars) why = 'terlalu panjang';
    else if ((count[division] ?? 0) >= cfg.perDivision) why = 'melebihi batas per divisi';
    if (why) rejected.push({ division, text: text.slice(0, 120), why });
    else { count[division] = (count[division] ?? 0) + 1; accepted.push({ division, text, evidence }); }
  }
  return { accepted, rejected };
}

/** Block appended to every agent task of a division. Empty when there is nothing current. */
export function directiveBlock(doc, companyName, nowMs) {
  const key = COMPANY_KEYS[companyName];
  if (!key || !doc?.items || !(Date.parse(doc.expiresAt) > nowMs)) return '';
  const mine = doc.items.filter((i) => i.division === key);
  if (!mine.length) return '';
  return `\n\n=== UPDATE STRATEGI ${doc.week} (rapat insight; berlaku sampai ${doc.expiresAt.slice(0, 10)}) ===\n`
    + mine.map((i) => `- ${i.text} (bukti: ${i.evidence.join(', ')})`).join('\n')
    + '\nIni saran strategi. Larangan owner, aturan fakta, skema, dan gerbang kode tetap lebih tinggi.\n=== AKHIR UPDATE ===';
}

export const PROPOSAL_SECTIONS = ['Ringkasan', 'Bukti permintaan', 'Pembeli', 'Isi produk', 'Kompetitor', 'Harga dan biaya', 'Cara jual', 'Sinergi', 'Uji 14 hari', 'Risiko', 'Yang dibutuhkan dari owner'];

/** Structural gate of a product proposal. URLs are checked separately (report-check). */
export function checkProposal(text, ids) {
  const t = String(text);
  const missing = PROPOSAL_SECTIONS.filter((s) => !new RegExp(`^##\\s+${s}`, 'im').test(t));
  if (missing.length) return { ok: false, reason: `bagian hilang: ${missing.join(', ')}` };
  const cited = [...ids].filter((id) => t.includes(`[${id}]`));
  if (cited.length < 2) return { ok: false, reason: 'minimal 2 bukti data harus dikutip dengan id, mis. [ED-TOP1]' };
  if (!/Rp\s?\d/.test(t)) return { ok: false, reason: 'tidak ada harga rupiah' };
  return { ok: true, reason: 'lengkap' };
}

export const productOpen = (products) => (products ?? []).some((p) => ['diajukan', 'disetujui', 'berjalan'].includes(p.status));
export const MAX_FAILS = 2;

/** One step at a time: weekly meeting first, then a product proposal when no product is waiting or running. */
export function nextStep(state, { nowMs, ready, products }) {
  const week = isoWeek(new Date(nowMs));
  if (state.current) return { action: 'check' };
  if (!ready.ready) return { action: 'wait', reason: ready.reason };
  if (state.meetingWeek !== week) return { action: 'meeting', week };
  if (state.productWeek !== week && !productOpen(products)) return { action: 'product', week };
  return { action: 'wait', reason: `rapat dan pengajuan ${week} sudah dikerjakan` };
}
