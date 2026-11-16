// Inti deterministik divisi Mega Web: semua yang TIDAK perlu AI (slug, meta turunan, duplikasi topik,
// usul tautan internal, skor antrean topik, verifikasi URL/tanggal, perakitan payload agen).
// Murni dan bisa diuji; fetch bisa disuntik. Lihat docs/megaweb/WORKFLOW.md.

const STOP = new Set(["yang", "dan", "di", "ke", "dari", "untuk", "dengan", "atau", "adalah", "ini", "itu", "pada", "dalam", "agar", "serta", "bagi", "para", "sebuah", "the", "a", "of", "and", "to", "for"]);

const fold = (s = "") => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function slugify(text, { max = 70 } = {}) {
  const words = fold(text).replace(/&/g, " dan ").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let slug = words.join("-");
  if (slug.length > max) {
    // Buang kata sambung dulu, baru potong di batas kata.
    const kept = words.filter((w) => !STOP.has(w));
    slug = kept.join("-");
    while (slug.length > max && kept.length > 1) { kept.pop(); slug = kept.join("-"); }
  }
  return slug.slice(0, max).replace(/-+$/g, "");
}

/** Pastikan slug unik terhadap daftar yang ada: x, x-2, x-3, ... */
export function uniqueSlug(base, existing) {
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function plain(md = "") {
  return String(md)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`|~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const wordCount = (md) => (plain(md) ? plain(md).split(" ").length : 0);
export const readingMinutes = (md) => Math.max(1, Math.ceil(wordCount(md) / 200));

export function truncateAtWord(text, max) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const i = cut.lastIndexOf(" ");
  return (i > max * 0.6 ? cut.slice(0, i) : t.slice(0, max)).replace(/[\s,;:.-]+$/g, "");
}

/** Meta turunan awal. Batas mengikuti lib/seoCheck.js situs: title 30-60, description 110-160. */
export function deriveMeta({ title, excerpt, content, brand = "Mega Class Digital" }) {
  let meta_title = truncateAtWord(title, 60);
  if (meta_title.length < 30 && `${meta_title} | ${brand}`.length <= 60) meta_title = `${meta_title} | ${brand}`;
  const source = excerpt || plain(content).slice(0, 400);
  let meta_description = truncateAtWord(source, 155);
  return { meta_title, meta_description, reading_minutes: readingMinutes(content) };
}

const tokens = (s) => new Set(fold(s).replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
export function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Topik dianggap duplikat bila kata kunci/judul terlalu mirip dengan artikel yang ada. */
export function findDuplicateTopic(keyword, existing, threshold = 0.6) {
  let best = null;
  for (const a of existing) {
    const s = Math.max(similarity(keyword, a.focus_keyword || ""), similarity(keyword, a.title || ""), similarity(slugify(keyword), a.slug || ""));
    if (s >= threshold && (!best || s > best.score)) best = { slug: a.slug, title: a.title, score: Number(s.toFixed(2)) };
  }
  return best;
}

/** Usul tautan internal: cluster sama dan irisan kata kunci. Kode mengusulkan; penyisipan kalimat bisa oleh AI. */
export function suggestInternalLinks(article, candidates, max = 5) {
  const linked = new Set([...String(article.content || "").matchAll(/\/artikel\/([a-z0-9-]+)/g)].map((m) => m[1]));
  return candidates
    .filter((c) => c.slug && c.slug !== article.slug && !linked.has(c.slug))
    .map((c) => {
      const sameCluster = article.cluster && c.cluster === article.cluster ? 0.5 : 0;
      const kw = Math.max(similarity(article.focus_keyword || article.title, c.focus_keyword || c.title), similarity(article.title, c.title));
      return { slug: c.slug, title: c.title, score: Number((sameCluster + kw).toFixed(2)), reason: sameCluster ? "cluster sama" : "topik berkaitan" };
    })
    .filter((x) => x.score >= 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

/**
 * Skor peluang topik/halaman dari Search Console. Tertinggi: tayangan banyak, klik sedikit, posisi 4-20
 * (hampir halaman satu: tambahan kecil memberi dampak terbesar).
 */
export function opportunityScore({ impressions = 0, clicks = 0, position = 0 }) {
  if (impressions <= 0) return 0;
  const ctr = clicks / impressions;
  const band = position >= 4 && position <= 20 ? 1 : position > 20 ? 0.4 : 0.2;
  return Math.round(impressions * (1 - Math.min(ctr, 1)) * band);
}

/** Tanggal sumber harus valid dan tidak lebih tua dari maxAgeDays; hasilnya ditentukan kode, bukan AI. */
export function checkSourceDate(dateStr, { now = new Date(), maxAgeDays = 730 } = {}) {
  const d = new Date(dateStr);
  if (!dateStr || Number.isNaN(d.getTime())) return { ok: false, reason: "tanggal tidak valid" };
  if (d > new Date(now.getTime() + 86400000)) return { ok: false, reason: "tanggal di masa depan" };
  const age = Math.floor((now - d) / 86400000);
  return age > maxAgeDays ? { ok: false, reason: `terlalu lama (${age} hari)` } : { ok: true, ageDays: age };
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1)/i;
export function checkUrlShape(url) {
  let u;
  try { u = new URL(url); } catch { return { ok: false, reason: "URL tidak valid" }; }
  if (u.protocol !== "https:") return { ok: false, reason: "bukan https" };
  if (PRIVATE_HOST.test(u.hostname)) return { ok: false, reason: "host privat" };
  return { ok: true };
}

/** Verifikasi sumber: bentuk URL lalu fetch (disuntik agar bisa diuji). Mengembalikan status nyata, tidak percaya klaim AI. */
export async function verifyUrl(url, { fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  const shape = checkUrlShape(url);
  if (!shape.ok) return shape;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: "GET", redirect: "follow", signal: ctl.signal, headers: { "User-Agent": "MegaWebSourceCheck/1.0" } });
    return res.status >= 200 && res.status < 400 ? { ok: true, status: res.status, finalUrl: res.url || url } : { ok: false, reason: `HTTP ${res.status}`, status: res.status };
  } catch (e) {
    return { ok: false, reason: e.name === "AbortError" ? "timeout" : String(e.message).slice(0, 80) };
  } finally {
    clearTimeout(t);
  }
}

/** Gerbang tulis agen: salinan aturan lib/articleModel.js situs (validateAgentDraft). */
export function validateAgentDraft(p) {
  const errors = [];
  if (!p.title) errors.push("title kosong");
  if (!p.slug) errors.push("slug kosong");
  if (!p.content) errors.push("content kosong");
  if (!["draft", "review"].includes(p.status)) errors.push(`status agen harus draft/review, bukan "${p.status}"`);
  if (p.is_published) errors.push("agen tidak boleh menerbitkan");
  if (p.ai_generated !== true) errors.push("ai_generated harus true");
  if (!p.agent_run_id) errors.push("agent_run_id wajib");
  return { ok: errors.length === 0, errors };
}

/**
 * Rakit payload artikel dari draf AI + brief. Semua yang deterministik diisi KODE: slug, meta turunan,
 * status, penanda agen. AI hanya menyumbang judul, isi, kutipan, faq, sumber, dan kata kunci.
 */
export function buildAgentPayload({ draft, brief = {}, runId, existingSlugs = [], category = "", now = new Date() }) {
  const slug = uniqueSlug(slugify(draft.slug_hint || draft.title), existingSlugs);
  const meta = deriveMeta({ title: draft.title, excerpt: draft.excerpt, content: draft.content });
  const payload = {
    title: draft.title,
    slug,
    excerpt: draft.excerpt || "",
    content: draft.content,
    content_type: "markdown",
    category: category || draft.category || undefined,
    focus_keyword: draft.focus_keyword || brief.keyword,
    secondary_keywords: Array.isArray(draft.secondary_keywords) ? draft.secondary_keywords.join(", ") : draft.secondary_keywords,
    meta_title: draft.meta_title || meta.meta_title,
    meta_description: draft.meta_description || meta.meta_description,
    faq: (draft.faq || []).filter((x) => x?.q && x?.a),
    sources: (draft.sources || []).filter((x) => x?.url),
    search_intent: brief.intent,
    funnel_stage: brief.funnel,
    cluster: brief.cluster,
    target_audience: brief.audience,
    brief: { angle: brief.angle || "", outline: brief.outline || [] },
    research: draft.research,
    status: "review",
    is_published: false,
    ai_generated: true,
    agent_run_id: runId,
    updated_at: now.toISOString(),
  };
  const clean = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined && v !== ""));
  return { payload: clean, check: validateAgentDraft(clean) };
}
