// Pengayaan artikel sebelum dikirim ke admin: KODE mengisi semua yang bisa dihitung (sumber, tautan internal, penulis, kategori, gerbang cek-SEO),
// AI hanya menyumbang yang butuh penilaian (kata kunci, FAQ, sudut pandang, alt text) lewat blok "META:" yang divalidasi di sini.
// Murni dan diuji (tests/marketing-enrich.test.mjs). Aturan cek SEO sama persis dengan panel admin (lib/seoCheck.js situs).
import { slugify, similarity } from '../megaweb/core.mjs';

export const META_RE = /META:[\s*_`a-z]{0,20}[\[{]/i;
export const INTENTS = ['informational', 'commercial', 'transactional', 'navigational'];
export const FUNNELS = ['awareness', 'consideration', 'decision'];
export const CATEGORIES = ['Umum', 'Website', 'SEO', 'Marketing'];
export const AUTHOR = { author_name: 'Tim Mega Class Digital', author_role: 'Agensi pembuatan website dan software untuk UMKM dan bisnis di Indonesia' };
const SITE_HOST = 'megaclassdigital.com';

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// "META: {json}" di komentar agen -> objek mentah (atau null). Toleran terhadap pagar kode dan teks di sekitarnya.
export function parseMeta(comment = '') {
  const t = String(comment);
  const at = t.search(META_RE);
  if (at < 0) return null;
  const rest = t.slice(at);
  const start = rest.search(/\{/);
  const end = rest.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { const o = JSON.parse(rest.slice(start, end + 1)); return o && typeof o === 'object' ? o : null; } catch { return null; }
}

// Turunan dari judul/isi, dipakai bila AI tidak memberi (atau memberi yang tidak valid). Murni heuristik.
export function deriveFallbacks({ title = '', content = '' }) {
  const t = String(title).toLowerCase();
  const cleaned = t.replace(/^(panduan lengkap|panduan|cara|tips|apa itu|mengenal)\s+/i, '').replace(/\b20\d{2}\b/g, ' ').replace(/\s+/g, ' ').trim();
  const kw = cleaned.split(' ').filter(Boolean).slice(0, 4).join(' ');
  const blob = `${title} ${content.slice(0, 600)}`.toLowerCase();
  const category = /seo|google|peringkat|ranking|search/.test(blob) ? 'SEO' : /marketing|iklan|promosi|konten|media sosial/.test(blob) ? 'Marketing' : /website|web|landing|toko online|domain|hosting|harga|biaya/.test(blob) ? 'Website' : 'Umum';
  const commercial = /harga|biaya|tarif|jasa|terbaik|vs |perbandingan|paket/.test(t);
  return {
    focus_keyword: kw,
    search_intent: commercial ? 'commercial' : 'informational',
    funnel_stage: commercial ? 'consideration' : 'awareness',
    cluster: slugify(kw).split('-').slice(0, 3).join('-'),
    target_audience: 'Pemilik UMKM dan bisnis kecil di Indonesia yang berencana membuat website',
    category,
  };
}

// Meta mentah dari AI -> hanya field yang lolos validasi. Yang tidak lolos dibuang (pengisi: deriveFallbacks).
export function sanitizeMeta(raw, { title = '' } = {}) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  const kw = clip(m.focus_keyword, 80);
  if (kw.length >= 3 && String(title).toLowerCase().includes(kw.toLowerCase())) out.focus_keyword = kw;
  const sec = (Array.isArray(m.secondary_keywords) ? m.secondary_keywords : String(m.secondary_keywords || '').split(',')).map((x) => clip(x, 60)).filter((x) => x.length >= 3).slice(0, 6);
  if (sec.length) out.secondary_keywords = sec.join(', ');
  if (INTENTS.includes(m.search_intent)) out.search_intent = m.search_intent;
  if (FUNNELS.includes(m.funnel_stage)) out.funnel_stage = m.funnel_stage;
  const cl = slugify(clip(m.cluster, 60)).slice(0, 40);
  if (cl) out.cluster = cl;
  const aud = clip(m.target_audience, 140);
  if (aud.length >= 10) out.target_audience = aud;
  const angle = clip(m.angle, 300);
  const outline = (Array.isArray(m.outline) ? m.outline : []).map((x) => clip(x, 120)).filter(Boolean).slice(0, 10);
  if (angle || outline.length) out.brief = { angle, outline };
  const faq = (Array.isArray(m.faq) ? m.faq : []).map((x) => ({ q: clip(x?.q, 140), a: clip(x?.a, 500) })).filter((x) => x.q.length >= 10 && x.a.length >= 20 && words(x.a) <= 80).slice(0, 5);
  if (faq.length) out.faq = faq;
  const alt = clip(m.image_alt_text, 125);
  if (alt.length >= 10) out.image_alt_text = alt;
  const mt = clip(m.meta_title, 70);
  if (mt.length >= 30 && mt.length <= 60) out.meta_title = mt;
  const md = clip(m.meta_description, 175);
  if (md.length >= 110 && md.length <= 160) out.meta_description = md;
  if (out.focus_keyword) {
    const k = out.focus_keyword.toLowerCase();
    if (out.meta_title && !out.meta_title.toLowerCase().includes(k)) delete out.meta_title;
    if (out.meta_description && !out.meta_description.toLowerCase().includes(k)) delete out.meta_description;
  }
  return out;
}

// Tautan luar di isi -> sumber rujukan [{title, url}] (bisa dikutip pembaca, tampil di bagian "Sumber").
export function extractSources(content = '') {
  const seen = new Set();
  const out = [];
  const push = (title, url) => {
    const u = url.replace(/[).,;]+$/, '');
    if (!/^https?:\/\//i.test(u) || u.includes(SITE_HOST) || seen.has(u)) return;
    seen.add(u);
    let host = u; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch {}
    out.push({ title: clip(title, 120) || host, url: u });
  };
  for (const m of String(content).matchAll(/(?<!!)\[([^\]]*)\]\((https?:\/\/[^)\s]+)[^)]*\)/g)) push(m[1], m[2]);
  for (const m of String(content).matchAll(/https?:\/\/[^\s)>\]]+/g)) push('', m[0]);
  return out;
}

export const countInternal = (content = '') => [...String(content).matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].filter((m) => m[1].startsWith('/') || m[1].includes(SITE_HOST)).length;

// Cek SEO minimal 3 tautan internal: bila kurang, tambahkan blok "Baca juga" (halaman inti + artikel terkait). Tidak mengubah isi yang ada.
export function ensureInternalLinks(content, { related = [], min = 3 } = {}) {
  if (countInternal(content) >= min) return content;
  const core = [
    ['Lihat layanan pembuatan website Mega Class Digital', '/jasa-website'],
    ['Contoh website yang pernah kami kerjakan', '/portfolio'],
    ['Konsultasi langsung dengan tim kami', '/kontak'],
  ];
  const have = new Set([...String(content).matchAll(/\]\((\/[^)\s]*)\)/g)].map((m) => m[1]));
  const lines = [...related.slice(0, 2).map((r) => `- [${r.title}](/artikel/${r.slug})`), ...core.filter(([, u]) => !have.has(u)).map(([t, u]) => `- [${t}](${u})`)];
  return `${String(content).replace(/\s+$/, '')}\n\n## Baca juga dan langkah berikutnya\n\n${lines.join('\n')}\n`;
}

// Meta description cadangan 110-160 karakter dari isi (dipotong di batas kata), bila AI tidak memberi yang valid.
export function deriveDescription({ excerpt = '', content = '' }) {
  const prose = String(content).split(/\n\n/).map((p) => p.trim()).filter((p) => p && !/^[#\-|>!\d]/.test(p)).join(' ');
  const text = `${prose || excerpt}`.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+|[*_`]/g, '').replace(/\s+/g, ' ').trim();
  if (text.length <= 160) return text.length >= 110 ? text : '';
  const cut = text.slice(0, 158);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.\s]+$/, '')}.`;
}

// Rakit pengayaan: payload dari buildAgentPayload + meta AI (opsional) + data DB. Hasil: payload baru (tidak memutasi input).
export function enrichPayload(payload, { meta = null, existing = [] } = {}) {
  const fb = deriveFallbacks({ title: payload.title, content: payload.content });
  const m = sanitizeMeta(meta, { title: payload.title });
  const related = existing.filter((a) => a.slug !== payload.slug).map((a) => ({ slug: a.slug, title: a.title, score: Math.max(similarity(payload.title, a.title || ''), similarity(payload.title, a.focus_keyword || '')) })).filter((x) => x.score >= 0.25).sort((a, b) => b.score - a.score);
  const content = ensureInternalLinks(payload.content, { related });
  const kw = m.focus_keyword || fb.focus_keyword;
  const p = {
    ...payload,
    content,
    focus_keyword: kw,
    secondary_keywords: m.secondary_keywords ?? payload.secondary_keywords,
    search_intent: m.search_intent || fb.search_intent,
    funnel_stage: m.funnel_stage || fb.funnel_stage,
    cluster: m.cluster || fb.cluster,
    target_audience: m.target_audience || fb.target_audience,
    category: payload.category || fb.category,
    ...AUTHOR,
    sources: (payload.sources?.length ? payload.sources : extractSources(content)),
    faq: m.faq?.length ? m.faq : payload.faq,
    brief: m.brief || payload.brief,
    image_alt_text: m.image_alt_text || payload.image_alt_text,
  };
  // Meta dari AI dipakai bila lolos; kalau tidak, dari turunan kode asalkan memuat kata kunci.
  const keep = (field, v) => { if (v) p[field] = v; };
  keep('meta_title', m.meta_title);
  keep('meta_description', m.meta_description);
  // Judul SEO yang kepanjangan atau tanpa kata kunci: potong di batas kata dari usulan AI/judul asli, asalkan hasilnya 30-60 dan memuat kata kunci.
  const fits = (t) => t.length >= 30 && t.length <= 60 && t.toLowerCase().includes(kw.toLowerCase());
  const cutTitle = (t) => { const s = String(t ?? '').trim(); return s.length <= 60 ? s : s.slice(0, 61).replace(/\s+\S*$/, '').replace(/[\s,;:|-]+$/, ''); };
  if (!fits(String(p.meta_title ?? p.title))) keep('meta_title', [meta?.meta_title, payload.title].map(cutTitle).find(fits));
  const d = String(p.meta_description ?? '').length;
  if (d < 110 || d > 160) keep('meta_description', deriveDescription(p));
  if (!(p.meta_title || '').toLowerCase().includes(kw.toLowerCase())) {
    const t = `${kw.charAt(0).toUpperCase()}${kw.slice(1)}: ${payload.title}`;
    p.meta_title = t.length <= 60 && t.length >= 30 ? t : p.meta_title;
  }
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)));
}
