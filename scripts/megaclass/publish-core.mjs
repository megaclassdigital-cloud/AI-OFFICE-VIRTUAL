// publish-core.mjs — logika MURNI penerbitan Mega Class: caption, validasi paket, hash isi, pagar posting. Tanpa I/O, tanpa LLM.
// Prinsip: posting hanya bila (1) owner approve DAN hash paket sekarang = hash saat approve, (2) saklar live platform dinyalakan owner,
// (3) tidak sedang dijeda, (4) jeda 2 hari terpenuhi, (5) belum pernah diposting/tidak pasti untuk konten x platform itu. Salah satu gagal = tidak posting.
import { createHash } from 'node:crypto';
import { waLink } from './leads.mjs';
import { deriveTitle } from '../autopost/package.mjs';

export const DEFAULT_SETTINGS = Object.freeze({ paused: true, platforms: { instagram: { live: false }, tiktok: { live: false } }, minGapHours: 44, maxPerDayPerPlatform: 1, utcOffsetMinutes: 420 });
export const mergeSettings = (user = {}) => ({ ...DEFAULT_SETTINGS, ...user, platforms: { instagram: { ...DEFAULT_SETTINGS.platforms.instagram, ...(user.platforms?.instagram ?? {}) }, tiktok: { ...DEFAULT_SETTINGS.platforms.tiktok, ...(user.platforms?.tiktok ?? {}) } } });
export const BLOCKING = ['diposting', 'sedang_diposting', 'tidak_pasti'];

export function pngSize(buf) { return buf && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null; }

/** Baris CTA dipasang KODE (agent tidak boleh menulis nomor/URL). */
export function ctaLine(plan, config, code) {
  if (plan.cta === 'wa') return `Chat WhatsApp: ${waLink({ phone: config.whatsapp.phone, code })}`;
  if (plan.cta === 'web') return `Info lengkap: ${config.site}`;
  if (plan.cta === 'follow') return 'Ikuti akun ini untuk tips website bisnis berikutnya.';
  if (plan.cta === 'simpan') return 'Simpan konten ini untuk referensi Anda.';
  return '';
}

/** Caption akhir: caption brief + baris CTA + hashtag (maks N, tanpa duplikat). */
export function composeCaption({ brief, plan, config }) {
  const base = String(brief.design?.caption || [brief.hook, ...(brief.story ?? []).slice(0, 2)].join(' ')).trim();
  const cta = ctaLine(plan, config, plan.id);
  const tags = [...new Set(config.hashtags ?? [])].slice(0, config.publish?.maxHashtags ?? 5).filter((h) => !base.includes(h));
  const parts = [base, cta, tags.join(' ')].filter(Boolean);
  return { caption: base, cta, hashtags: tags, captionFull: parts.join('\n\n') };
}

const sha = (x) => createHash('sha256').update(x).digest('hex');
/** Hash isi paket: caption akhir, sidik jari render, daftar format. Berubah satu hal = approval lama tidak berlaku. */
export const packageHash = ({ captionFull, fingerprint, format, platforms }) => sha(JSON.stringify({ captionFull, fingerprint, format, platforms: [...platforms].sort() })).slice(0, 32);

/** Validasi paket (murni). media: { slides:[{name,size}], video:{bytes, file}|null }. */
export function validatePackage({ plan, media, captionFull, config }) {
  const errors = [];
  const cap = config.publish?.captionMax ?? {};
  for (const p of plan.platforms) if (captionFull.length > (cap[p] ?? 2200)) errors.push(`caption ${captionFull.length} karakter melebihi batas ${p} (${cap[p] ?? 2200})`);
  if (!captionFull.trim()) errors.push('caption kosong');
  if (plan.format === 'video-faceless') {
    if (plan.platforms.includes('instagram')) errors.push('video-faceless tidak boleh ke Instagram (butuh MP4)');
    if (!media.video || media.video.bytes < 20_000) errors.push('berkas video tidak ada atau kosong');
    else if (!/\.(webm|mp4)$/i.test(media.video.file)) errors.push('format video harus webm/mp4');
  } else {
    const [min, max] = plan.format === 'single-design' ? [1, 1] : [3, 8];
    if (media.slides.length < min || media.slides.length > max) errors.push(`jumlah gambar ${media.slides.length} di luar ${min}-${max}`);
    for (const s of media.slides) if (!s.size) errors.push(`${s.name}: bukan PNG sah`); else if (s.size.w !== 1080 || s.size.h !== 1350) errors.push(`${s.name}: ${s.size.w}x${s.size.h}, seharusnya 1080x1350`);
  }
  return errors;
}

/** Keputusan terakhir owner untuk id (append-only; yang terbaru berlaku). */
export const latestDecision = (decisions, id) => [...decisions].filter((d) => d.id === id).sort((a, b) => String(a.at).localeCompare(String(b.at))).pop() ?? null;

export const ledgerBlocks = (ledger, content, platform) => ledger.find((e) => e.mode === 'live' && e.content === content && e.platform === platform && BLOCKING.includes(e.status)) ?? null;
const dayKey = (ms, off) => new Date(ms + off * 60000).toISOString().slice(0, 10);

/**
 * Boleh posting LIVE sekarang? Mengembalikan { ok, reasons[] }. Semua pagar diperiksa dan dilaporkan sekaligus (supaya owner tahu apa yang menahan).
 * input: { settings, platform, content, hash, decision, ledger, nowMs }
 */
export function canPublish({ settings, platform, content, hash, decision, ledger, nowMs }) {
  const s = mergeSettings(settings); const reasons = [];
  if (s.paused) reasons.push('penerbitan dijeda (paused)');
  if (!s.platforms[platform]?.live) reasons.push(`saklar live ${platform} belum dinyalakan owner`);
  if (!decision || decision.decision !== 'approve') reasons.push(decision?.decision === 'reject' ? 'owner menolak konten ini' : 'belum di-approve owner');
  else if (decision.hash !== hash) reasons.push('isi paket berubah sejak approve (hash tidak cocok); butuh approve ulang');
  else if (decision.platforms && !decision.platforms.includes(platform)) reasons.push(`owner tidak menyetujui platform ${platform}`);
  const blocking = ledgerBlocks(ledger, content, platform);
  if (blocking) reasons.push(`sudah ${blocking.status.replace('_', ' ')} di ${platform} (${blocking.at})`);
  const posted = ledger.filter((e) => e.mode === 'live' && e.platform === platform && ['diposting', 'sedang_diposting', 'tidak_pasti'].includes(e.status));
  const last = posted.map((e) => Date.parse(e.at)).sort((a, b) => b - a)[0];
  if (last && nowMs - last < s.minGapHours * 3_600_000) reasons.push(`jeda belum terpenuhi (${Math.ceil((s.minGapHours * 3_600_000 - (nowMs - last)) / 60000)} menit lagi)`);
  const today = posted.filter((e) => dayKey(Date.parse(e.at), s.utcOffsetMinutes) === dayKey(nowMs, s.utcOffsetMinutes)).length;
  if (today >= s.maxPerDayPerPlatform) reasons.push(`batas harian ${platform} tercapai`);
  return { ok: reasons.length === 0, reasons };
}

/** Pilih satu pekerjaan berikutnya: butir menunggu/disetujui, urut minggu lalu id, platform pertama yang lolos pagar. */
export function nextPublication({ items, decisions, hashes, ledger, settings, nowMs }) {
  const cands = items.filter((i) => ['menunggu', 'disetujui', 'tayang'].includes(i.status ?? 'rencana')).sort((a, b) => a.week.localeCompare(b.week) || a.id.localeCompare(b.id));
  const blocked = [];
  for (const it of cands) for (const platform of it.platforms) {
    const d = latestDecision(decisions, it.id); if (d?.decision !== 'approve') continue;
    const r = canPublish({ settings, platform, content: it.id, hash: hashes[it.id], decision: d, ledger, nowMs });
    if (r.ok) return { job: { id: it.id, platform, item: it }, blocked };
    blocked.push({ id: it.id, platform, reasons: r.reasons });
  }
  return { job: null, blocked };
}

export { deriveTitle };
