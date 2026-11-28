// email-en.mjs — validasi dan tanda tangan email dingin BAHASA INGGRIS untuk pasar luar negeri (market 'eu' atau 'us'). MURNI, dites.
// Aturan hukum yang dijaga kode: tidak ke domain .de/.at (butuh persetujuan lebih dulu), identitas pengirim jelas, cara berhenti satu kalimat.
export const BLOCKED_TLDS = /\.(de|at)$/i;
const EN_FLATTERY = /\b(i hope this (email|message) finds you|i came across|i wanted to reach out|i'm reaching out|my name is|hope you('re| are) (doing )?well|impressive|amazing|love what you)\b/i;
const EN_JARGON = /\b(synergy|leverage|cutting-edge|game[- ]changer|revolutionary|state-of-the-art|best-in-class|world-class|unlock|supercharge|skyrocket|seamless|holistic)\b/i;
const EN_SPAM = /\b(free!*|100% (guaranteed|safe)|guaranteed|click here|act now|limited time|bonus|huge discount|buy now|risk[- ]free)\b/i;
const EN_OVERCLAIM = /\b(many (patients|customers|clients|buyers|people)|most (customers|patients|clients)|\d+ ?%|(increase|improve|boost)(s|d)? (your |the |clinic )?(efficiency|revenue|sales|bookings|conversions?|traffic)|this morning|yesterday|integrat\w+ with your (existing )?system|(lose|losing|lost) (customers|patients|sales|clients))\b/i;
const AI_PUNCT = /[—–…“”‘’!]|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const BRAND = 'Mega Class Digital';

export function validateEmailDraftEn(d, { suppression = [], existing = [], tahap = 1 } = {}) {
  const to = String(d?.to ?? '').trim().toLowerCase(); const subject = String(d?.subject ?? '').trim(); const body = String(d?.body ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return { ok: false, alasan: 'invalid recipient address' };
  if (BLOCKED_TLDS.test(to.split('@')[1] ?? '')) return { ok: false, alasan: 'recipient in DE/AT: B2B cold email needs prior consent, skipped' };
  if (suppression.includes(to)) return { ok: false, alasan: 'ada di daftar tolak' };
  if (tahap === 1 && existing.includes(to)) return { ok: false, alasan: 'sudah pernah dihubungi' };
  if (subject.length < 6 || subject.length > 60) return { ok: false, alasan: 'subject must be 6-60 characters' };
  if (/mega class digital/i.test(subject)) return { ok: false, alasan: 'subject must not contain the sender company name' };
  if (/\?/.test(subject)) return { ok: false, alasan: 'subject must not be a question' };
  if (/^(re|fwd?):/i.test(subject)) return { ok: false, alasan: 'subject must not fake a reply' };
  const [lo, hi] = tahap === 2 ? [150, 600] : [280, 900];
  if (body.length < lo || body.length > hi) return { ok: false, alasan: `body must be ${lo}-${hi} characters` };
  if (/https?:\/\//i.test(body)) return { ok: false, alasan: 'no links in body (the code adds the signature)' };
  if (EN_SPAM.test(subject + ' ' + body)) return { ok: false, alasan: 'spam trigger word' };
  if (AI_PUNCT.test(subject + ' ' + body)) return { ok: false, alasan: 'AI-style punctuation (exclamation, em dash, ellipsis, curly quotes, emoji)' };
  if (EN_FLATTERY.test(body)) return { ok: false, alasan: 'opens with flattery or a stock opener (template smell)' };
  if (EN_OVERCLAIM.test(body)) return { ok: false, alasan: 'unprovable claim (many customers, percentages, increase efficiency/revenue, "this morning", integration promises): state only what is visible on their site' };
  if (EN_JARGON.test(body)) return { ok: false, alasan: 'marketing jargon: write like a person talking to a business owner' };
  if (!/mega class digital/i.test(body)) return { ok: false, alasan: 'body must mention Mega Class Digital' };
  if (!/(website|web design|landing page|booking|online store|software|seo|web app|ordering system)/i.test(body)) return { ok: false, alasan: 'body must say what is offered (website, booking system, SEO...)' };
  if ((body.match(/\?/g) ?? []).length !== 1) return { ok: false, alasan: 'exactly ONE clear question as the call to action' };
  if (!/^(hello|good (morning|afternoon|day))\b/i.test(body)) return { ok: false, alasan: 'start with a greeting ("Hello,")' };
  if (!/thank you/i.test(body)) return { ok: false, alasan: 'close with "Thank you for your time"' };
  if (!/no problem|no worries|that is (completely |perfectly )?fine/i.test(body)) return { ok: false, alasan: 'leave room to decline ("If not, no problem at all.")' };
  if (tahap === 1 && !(d?.temuan && String(d.temuan).trim().length >= 20)) return { ok: false, alasan: 'specific finding required (min 20 chars)' };
  return { ok: true, alasan: null };
}

/** Tanda tangan email luar negeri: identitas jelas, lokasi, dan cara berhenti satu kalimat (CAN-SPAM / ePrivacy untuk B2B). */
export function composeBodyEn(body, settings = {}) {
  const nama = String(settings.tanda_tangan ?? '').trim().split('\n')[0].trim() || 'Farrel';
  return [String(body).trim(), '', nama, BRAND, 'https://megaclassdigital.com', 'Jakarta, Indonesia', 'Not relevant? Reply "no" and I will not write again.'].join('\n');
}
