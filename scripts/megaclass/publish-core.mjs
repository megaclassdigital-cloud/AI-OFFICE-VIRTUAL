// publish-core.mjs — logika MURNI penerbitan Mega Class: caption, validasi paket, hash isi, pagar posting. Tanpa I/O, tanpa LLM.
// Prinsip: posting hanya bila (1) owner approve DAN hash paket sekarang = hash saat approve, (2) saklar live platform dinyalakan owner,
// (3) tidak sedang dijeda, (4) jeda 2 hari terpenuhi, (5) belum pernah diposting/tidak pasti untuk konten x platform itu. Salah satu gagal = tidak posting.
import { createHash } from 'node:crypto';
import { deriveTitle } from '../autopost/package.mjs';

export const DEFAULT_SETTINGS = Object.freeze({ paused: true, platforms: { instagram: { live: false }, tiktok: { live: false }, threads: { live: false } }, minGapHours: 40, maxPerDayPerPlatform: 1, maxPerWeek: 4, reserveVideoSlot: true, minVideoPerWeek: 1, utcOffsetMinutes: 420, calendar: [] });
export const mergeSettings = (user = {}) => ({ ...DEFAULT_SETTINGS, ...user, platforms: { instagram: { ...DEFAULT_SETTINGS.platforms.instagram, ...(user.platforms?.instagram ?? {}) }, tiktok: { ...DEFAULT_SETTINGS.platforms.tiktok, ...(user.platforms?.tiktok ?? {}) }, threads: { ...DEFAULT_SETTINGS.platforms.threads, ...(user.platforms?.threads ?? {}) } } });
/** Semua platform yang dikenal (satu konten tayang di ketiganya). */
export const ALL_PLATFORMS = Object.freeze(['instagram', 'tiktok', 'threads']);
export const BLOCKING = ['diposting', 'sedang_diposting', 'tidak_pasti'];

export function pngSize(buf) { return buf && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null; }

/** Baris CTA dipasang KODE (agent tidak boleh menulis nomor/URL). */
export function ctaLine(plan, config, code) {
  // 'wa': TIDAK ada link wa.me di caption (terasa spam; keputusan owner 14 Nov 2026). Ajakan chat cukup di video/desain.
  if (plan.cta === 'wa') return '';
  if (plan.cta === 'web') return `Info lengkap: ${config.site}`;
  if (plan.cta === 'follow') return 'Ikuti akun ini untuk tips website bisnis berikutnya.';
  if (plan.cta === 'simpan') return 'Simpan konten ini untuk referensi Anda.';
  return '';
}

/** Caption muat batas platform: buang hashtag dulu, lalu pangkas isi di batas kalimat/kata; baris CTA (dipasang kode) selalu utuh. */
export function fitCaption(base, cta, tags, max) {
  const join = (b, t) => [b, cta, t.join(' ')].filter(Boolean).join('\n\n');
  for (const n of [tags.length, 1, 0]) { const t = tags.slice(0, n); if (join(base, t).length <= max) return join(base, t); }
  const room = max - join('', []).length - 2; let cut = base.slice(0, Math.max(0, room - 1));
  const dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  cut = dot > room * 0.5 ? cut.slice(0, dot + 1) : cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length) + '…';
  return join(cut, []);
}

/** Caption akhir: caption brief + baris CTA + hashtag (maks N, tanpa duplikat). */
export function composeCaption({ brief, plan, config }) {
  const base = String(brief.design?.caption || [brief.hook, ...(brief.story ?? []).slice(0, 2)].join(' ')).trim();
  const cta = ctaLine(plan, config, plan.id);
  const tags = [...new Set(config.hashtags ?? [])].slice(0, config.publish?.maxHashtags ?? 5).filter((h) => !base.includes(h));
  const parts = [base, cta, tags.join(' ')].filter(Boolean);
  const captionFull = parts.join('\n\n');
  return { caption: base, cta, hashtags: tags, captionFull, captionThreads: fitCaption(base, cta, tags, config.publish?.captionMax?.threads ?? 500) };
}

const sha = (x) => createHash('sha256').update(x).digest('hex');
/** Hash isi paket: caption akhir, sidik jari render, daftar format. Berubah satu hal = approval lama tidak berlaku. */
export const packageHash = ({ captionFull, fingerprint, format, platforms, captionThreads = null }) => sha(JSON.stringify({ captionFull, fingerprint, format, platforms: [...platforms].sort(), ...(platforms.includes('threads') && captionThreads ? { captionThreads } : {}) })).slice(0, 32); // captionThreads hanya masuk hash bila Threads dituju: approval lama (IG/TikTok) tetap berlaku

/** Validasi paket (murni). media: { slides:[{name,size}], video:{bytes, file}|null }. */
export function validatePackage({ plan, media, captionFull, captionThreads = null, config }) {
  const errors = [];
  const cap = config.publish?.captionMax ?? {};
  for (const p of plan.platforms) { const txt = p === 'threads' && captionThreads ? captionThreads : captionFull; if (txt.length > (cap[p] ?? 2200)) errors.push(`caption ${txt.length} karakter melebihi batas ${p} (${cap[p] ?? 2200})`); }
  if (!captionFull.trim()) errors.push('caption kosong');
  if (plan.format === 'video-faceless') {
    if (media.video && !/\.mp4$/i.test(media.video.file) && plan.platforms.some((p) => p !== 'tiktok')) errors.push('video WebM hanya boleh ke TikTok; Instagram dan Threads butuh MP4');
    if (!media.video || media.video.bytes < 20_000) errors.push('berkas video tidak ada atau kosong');
    else if (media.video.audio === false) errors.push('video tidak bersuara (tidak ada aliran audio); render ulang dengan musik/efek');
    else if (media.video.narrated === false) errors.push('video tanpa narasi (TTS gagal saat render); render ulang setelah kuota TTS pulih');
    else if (Number.isFinite(media.video.meanDb) && media.video.meanDb < -40) errors.push(`audio video hampir senyap (${media.video.meanDb} dB); render ulang`);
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
/** Kunci minggu (Senin-Minggu, zona owner). */
export const weekKey = (ms, off = 420) => { const d = new Date(ms + off * 60000); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); };
/** Kelompok format untuk aturan campuran: desain (carousel/single-design) vs video. */
export const formatGroup = (format) => (format === 'video-faceless' ? 'video' : 'desain');
const FUNNEL_ORDER = { tofu: 0, mofu: 1, bofu: 2 };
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
  const fails = recentFails(ledger, content, platform, nowMs);
  if (fails.length >= MAX_FAILS) reasons.push(`${MAX_FAILS}x gagal; dicoba lagi otomatis setelah ${Math.ceil((Math.min(...fails) + FAIL_WINDOW_MS - nowMs) / 60000)} menit`);
  else if (fails.length && nowMs - Math.max(...fails) < RETRY_AFTER_MS) reasons.push('menunggu coba ulang setelah gagal');
  const blocking = ledgerBlocks(ledger, content, platform);
  if (blocking) reasons.push(`sudah ${blocking.status.replace('_', ' ')} di ${platform} (${blocking.at})`);
  const posted = ledger.filter((e) => e.mode === 'live' && e.platform === platform && ['diposting', 'sedang_diposting', 'tidak_pasti'].includes(e.status));
  const last = posted.map((e) => Date.parse(e.at)).sort((a, b) => b - a)[0];
  if (last && nowMs - last < s.minGapHours * 3_600_000) reasons.push(`jeda belum terpenuhi (${Math.ceil((s.minGapHours * 3_600_000 - (nowMs - last)) / 60000)} menit lagi)`);
  const today = posted.filter((e) => dayKey(Date.parse(e.at), s.utcOffsetMinutes) === dayKey(nowMs, s.utcOffsetMinutes)).length;
  if (today >= s.maxPerDayPerPlatform) reasons.push(`batas harian ${platform} tercapai`);
  const wk = weekKey(nowMs, s.utcOffsetMinutes);
  // Kuota dihitung per KONTEN yang MULAI tayang minggu ini: satu konten di tiga platform = 1. Konten yang sudah mulai tayang (minggu ini atau
  // sebelumnya) selalu boleh menyelesaikan platform lainnya dan tidak memakan kuota/slot minggu baru (bug 25 Nov: sisa TikTok paket lama menyedot slot video).
  const weekContents = contentsStartedInWeek(ledger, wk, s.utcOffsetMinutes);
  const alreadyStarted = ledger.some((e) => e.mode === 'live' && e.content === content && BLOCKING.includes(e.status));
  if (weekContents.length >= (s.maxPerWeek ?? 4) && !alreadyStarted) reasons.push(`kuota minggu ini penuh (${weekContents.length}/${s.maxPerWeek ?? 4} konten)`);
  return { ok: reasons.length === 0, reasons };
}

/** Konten yang POSTING PERTAMA-nya jatuh di minggu wk (urut waktu mulai). Penyelesaian platform paket lama tidak dihitung. Murni. */
export function contentsStartedInWeek(ledger, wk, off = 420) {
  const first = new Map();
  for (const e of ledger) { if (e.mode !== 'live' || !BLOCKING.includes(e.status)) continue; const t = Date.parse(e.at); if (!first.has(e.content) || t < first.get(e.content)) first.set(e.content, t); }
  return [...first].filter(([, t]) => weekKey(t, off) === wk).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}

export const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const MAX_FAILS = 3; // gagal sebelum klik final sebanyak ini dalam FAIL_WINDOW_MS = platform itu ditahan sementara (paket tidak menyumbat konten lain)
export const FAIL_WINDOW_MS = 6 * 3_600_000; // lalu dicoba lagi sendiri: perangkat mati/lambat tidak boleh membuat konten approved hangus
export const RETRY_AFTER_MS = 10 * 60_000;
export const STALE_POSTING_MS = 20 * 60_000;
const recentFails = (ledger, id, p, nowMs) => ledger.filter((e) => e.mode === 'live' && e.content === id && e.platform === p && e.status === 'gagal' && nowMs - Date.parse(e.at) < FAIL_WINDOW_MS).map((e) => Date.parse(e.at));
/** Catatan `sedang_diposting` yang menggantung (proses mati di tengah posting) jadi `tidak_pasti`: tidak pernah diulang otomatis, tidak menyumbat. Murni. */
export function recoverStale(ledger, nowMs) {
  let recovered = 0;
  const out = ledger.map((e) => { if (e.mode === 'live' && e.status === 'sedang_diposting' && nowMs - Date.parse(e.at) > STALE_POSTING_MS) { recovered++; return { ...e, status: 'tidak_pasti', reason: 'proses berhenti saat posting; periksa akun' }; } return e; });
  return { ledger: out, recovered };
}
/** Waktu buka slot kalender pada minggu wk (kunci Senin 'YYYY-MM-DD', zona owner) → epoch ms. slot: { day: 0=Min..6=Sab, time: 'HH:MM' }. */
export function slotOpenMs(wk, slot, off = 420) {
  const [y, m, d] = wk.split('-').map(Number); const [hh, mm] = String(slot.time ?? '00:00').split(':').map(Number);
  return Date.UTC(y, m - 1, d + ((Number(slot.day) + 6) % 7), hh || 0, mm || 0) - off * 60000;
}
const platformsOf = (it, d) => ALL_PLATFORMS.filter((p) => (it.platforms ?? []).includes(p) && (!d?.platforms || d.platforms.includes(p)));
const failsOf = (ledger, id, p, nowMs) => recentFails(ledger, id, p, nowMs).length;

/**
 * Pilih satu pekerjaan berikutnya. TERSTRUKTUR (setara Admin Publikasi EdukasiAI, ditambah kalender):
 *  1. PAKET ATOMIK: satu konten = satu paket ke semua platform yang di-approve, berurutan (Instagram, TikTok, Threads). Konten yang sudah mulai tayang
 *     dituntaskan DULU; konten lain tidak boleh menyalip. Platform yang gagalnya habis (macet) dilewati dan dilaporkan, bukan menyumbat antrean.
 *  2. KALENDER (settings.calendar): slot ke-n minggu ini dibuka pada hari+jam tetap dan memilih kelompok format (desain/video) selang-seling. Konten
 *     berikutnya baru boleh mulai setelah slot-nya terbuka; slot sudah terpakai semua = kuota penuh. Tanpa kalender: perilaku lama (cadangan slot video).
 *  3. URUTAN: yang paling dulu di-approve didahulukan (adil), bukan acak menurut format/corong.
 */
export function nextPublication({ items, decisions, hashes, ledger, settings, nowMs }) {
  const s = mergeSettings(settings); const wk = weekKey(nowMs, s.utcOffsetMinutes); const blocked = [];
  const cal = Array.isArray(s.calendar) ? s.calendar : [];
  const usable = items.filter((i) => ['menunggu', 'disetujui', 'tayang'].includes(i.status ?? 'rencana'));
  const approved = usable.filter((i) => latestDecision(decisions, i.id)?.decision === 'approve');
  const postedAny = (id) => ledger.some((e) => e.mode === 'live' && e.content === id && BLOCKING.includes(e.status));
  const firstPostMs = (id) => Math.min(...ledger.filter((e) => e.mode === 'live' && e.content === id && BLOCKING.includes(e.status)).map((e) => Date.parse(e.at)));
  const remaining = (it) => platformsOf(it, latestDecision(decisions, it.id)).filter((p) => !ledgerBlocks(ledger, it.id, p) && failsOf(ledger, it.id, p, nowMs) < MAX_FAILS);
  const tryContent = (it) => { // platform sisa pertama yang lolos; alasan platform sisa pertama dilaporkan bila tertahan
    const d = latestDecision(decisions, it.id); const rem = remaining(it);
    for (const platform of rem) { const r = canPublish({ settings, platform, content: it.id, hash: hashes[it.id], decision: d, ledger, nowMs }); if (r.ok) return { job: { id: it.id, platform, item: it } }; blocked.push({ id: it.id, platform, reasons: r.reasons }); break; }
    return null;
  };
  for (const it of approved) for (const p of platformsOf(it, latestDecision(decisions, it.id))) if (failsOf(ledger, it.id, p, nowMs) >= MAX_FAILS && !ledgerBlocks(ledger, it.id, p)) blocked.push({ id: it.id, platform: p, reasons: [`macet: ${MAX_FAILS}x gagal sebelum posting; dicoba lagi otomatis dalam 6 jam`] });

  // 1) paket yang sedang berjalan didahulukan dan tidak boleh disalip
  const running = approved.filter((i) => postedAny(i.id) && remaining(i).length).sort((a, b) => firstPostMs(a.id) - firstPostMs(b.id));
  if (running.length) {
    const r = tryContent(running[0]); if (r) return { ...r, blocked };
    return { job: null, blocked: [...blocked, ...running.slice(1).map((i) => ({ id: i.id, platform: remaining(i)[0], reasons: [`menunggu paket ${running[0].id} selesai di semua platform`] }))] };
  }

  const live = contentsStartedInWeek(ledger, wk, s.utcOffsetMinutes);
  const approvedAt = (it) => String(latestDecision(decisions, it.id)?.at ?? '');
  const byApproval = (a, b) => approvedAt(a).localeCompare(approvedAt(b)) || (FUNNEL_ORDER[a.funnel] ?? 9) - (FUNNEL_ORDER[b.funnel] ?? 9) || a.id.localeCompare(b.id);
  const fresh = approved.filter((i) => remaining(i).length);

  if (cal.length) {
    // 2) kalender: konten ke-(n+1) minggu ini memakai slot[n]
    const n = live.length;
    if (n >= cal.length) { for (const it of fresh) blocked.push({ id: it.id, platform: remaining(it)[0], reasons: [`kalender minggu ini penuh (${n}/${cal.length} slot terpakai)`] }); return { job: null, blocked }; }
    const slot = cal[n]; const openMs = slotOpenMs(wk, slot, s.utcOffsetMinutes);
    if (nowMs < openMs) { const why = `menunggu slot ${n + 1}/${cal.length}: ${DAY_NAMES[slot.day]} ${slot.time} (${slot.group})`; for (const it of fresh) blocked.push({ id: it.id, platform: remaining(it)[0], reasons: [why] }); return { job: null, blocked }; }
    const sorted = [...fresh].sort((a, b) => Number(formatGroup(b.format) === slot.group) - Number(formatGroup(a.format) === slot.group) || byApproval(a, b));
    for (const it of sorted) { const r = tryContent(it); if (r) return { ...r, blocked }; }
    return { job: null, blocked };
  }

  // Tanpa kalender (perilaku lama): campuran desain/video + cadangan slot video
  const started = new Set(live);
  const groupOf = (id) => formatGroup(items.find((i) => i.id === id)?.format);
  const postedByGroup = { desain: live.filter((id) => groupOf(id) === 'desain').length, video: live.filter((id) => groupOf(id) === 'video').length };
  const cap = s.maxPerWeek ?? 4; const minVideo = Math.max(0, Math.min(cap, s.minVideoPerWeek ?? 1));
  const cands = [...fresh].sort((a, b) => Number(started.has(b.id)) - Number(started.has(a.id)) || postedByGroup[formatGroup(a.format)] - postedByGroup[formatGroup(b.format)] || byApproval(a, b));
  for (const it of cands) {
    if (s.reserveVideoSlot !== false && formatGroup(it.format) === 'desain' && !started.has(it.id) && postedByGroup.video < minVideo && cap - live.length <= minVideo - postedByGroup.video) { blocked.push({ id: it.id, platform: remaining(it)[0], reasons: [`slot sisa minggu ini dicadangkan untuk video (target ${minVideo} video/minggu, baru ${postedByGroup.video})`] }); continue; }
    const r = tryContent(it); if (r) return { ...r, blocked };
  }
  return { job: null, blocked };
}

/** Papan kalender minggu ini untuk UI: tiap slot = terisi (konten, waktu) | terbuka | menunggu. Murni. */
export function weekCalendar({ items, ledger, settings, nowMs }) {
  const s = mergeSettings(settings); const cal = Array.isArray(s.calendar) ? s.calendar : []; const wk = weekKey(nowMs, s.utcOffsetMinutes);
  const wkLedger = ledger.filter((e) => e.mode === 'live' && BLOCKING.includes(e.status) && weekKey(Date.parse(e.at), s.utcOffsetMinutes) === wk);
  const order = contentsStartedInWeek(ledger, wk, s.utcOffsetMinutes);
  return cal.map((slot, i) => {
    const openMs = slotOpenMs(wk, slot, s.utcOffsetMinutes); const content = order[i] ?? null; const it = content ? items.find((x) => x.id === content) : null;
    const platforms = content ? [...new Set(wkLedger.filter((e) => e.content === content).map((e) => e.platform))] : [];
    return { index: i + 1, day: slot.day, dayName: DAY_NAMES[slot.day], time: slot.time, group: slot.group, openAt: new Date(openMs).toISOString(), state: content ? 'terisi' : (nowMs >= openMs ? 'terbuka' : 'menunggu'), content, format: it?.format ?? null, platforms };
  });
}

/** Antrean terurut untuk papan: semua konten approve + status tiap-tiap (siap/menunggu video/ditahan alasan). Murni. */
export function publishQueue(args) {
  const { items, decisions } = args; const out = []; const seen = new Set();
  let rest = items.filter((i) => latestDecision(decisions, i.id)?.decision === 'approve' && ['menunggu', 'disetujui', 'tayang'].includes(i.status ?? 'rencana'));
  const sim = { ...args, ledger: [...args.ledger] };
  for (let n = 0; n < rest.length * 2 && out.length < 12; n++) {
    const r = nextPublication({ ...sim, items }); if (!r.job || seen.has(r.job.id + r.job.platform)) break;
    seen.add(r.job.id + r.job.platform); out.push({ id: r.job.id, platform: r.job.platform, format: r.job.item.format, funnel: r.job.item.funnel });
    sim.ledger.push({ mode: 'live', status: 'diposting', content: r.job.id, platform: r.job.platform, at: new Date(sim.nowMs).toISOString() });
  }
  return out;
}

export { deriveTitle };
