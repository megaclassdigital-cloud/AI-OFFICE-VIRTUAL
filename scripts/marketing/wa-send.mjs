#!/usr/bin/env node
// wa-send.mjs — kirim WhatsApp cold reach lewat sesi WhatsApp tertaut milik JARVIS (jembatan Hermes, HTTP /send). Tanpa login QR sendiri.
//   node scripts/marketing/wa-send.mjs status            -> gerbang, jumlah siap, jembatan JARVIS
//   node scripts/marketing/wa-send.mjs test <nomor>      -> kirim SATU pesan uji ke nomor owner sendiri (di luar antrean dan batas)
//   node scripts/marketing/wa-send.mjs send-due          -> kirim satu prospek siap bila gerbang terbuka (startDate wajib terisi = tombol "mulai" dari owner)
// Aturan: pesan harus lolos validateWaMessage; salam waktu mengikuti jam WIB saat kirim; hanya dicatat 'sent' bila Hermes mengembalikan kode sukses.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canSendNow, appendEntry, readEntries, dayKey } from './coldreach-core.mjs';
import { validateWaMessage, normalizeWa } from './prospects-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'workspace', 'marketing', 'coldreach');
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const out = (o) => console.log(JSON.stringify(o, null, 1));

/** Murni: ganti salam "Selamat siang" sesuai jam WIB (pagi <11, siang 11-15, sore 15-18, malam selebihnya). */
export function greetNow(msg, nowMs = Date.now()) {
  const h = new Date(nowMs + 7 * 3600e3).getUTCHours();
  const g = h < 11 ? 'pagi' : h < 15 ? 'siang' : h < 18 ? 'sore' : 'malam';
  return String(msg).replace(/^Selamat (pagi|siang|sore|malam)\b/i, `Selamat ${g}`);
}

const BRIDGE = () => `http://127.0.0.1:${Number(process.env.WHATSAPP_BRIDGE_PORT || 3000)}`;
/** Kirim lewat jembatan WhatsApp JARVIS/Hermes (POST /send); jalur yang sama dengan laporan JARVIS ke owner. Sukses hanya bila success===true. */
export async function hermesSend(phone, message) {
  try {
    const res = await fetch(BRIDGE() + '/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000), body: JSON.stringify({ chatId: phone + '@s.whatsapp.net', message }) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok || b.success !== true) return { ok: false, detail: String(b.error || 'HTTP ' + res.status).slice(0, 300) };
    return { ok: true, receipt: String(b.messageId || b.messageIds?.at?.(-1) || '').slice(0, 200) };
  } catch (e) { return { ok: false, detail: String(e.message).slice(0, 300) }; }
}
const bridge = () => fetch(BRIDGE() + '/health', { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);

const cfg = () => rd(path.join(ROOT, 'divisions', 'marketing', 'coldreach.json'), {});
const settings = () => rd(path.join(ROOT, 'workspace', 'marketing', 'outreach-settings.json'), null);

function state() {
  const ledger = readEntries(path.join(DIR, 'ledger.jsonl')); const now = Date.now(); const today = dayKey(now);
  const sent = ledger.filter((e) => e.type === 'sent'); const sentToday = sent.filter((e) => dayKey(Date.parse(e.at)) === today).length;
  const lastSentAtMs = sent.length ? Date.parse(sent[sent.length - 1].at) : null;
  return { now, sentToday, lastSentAtMs };
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const c = cfg(); const s = state();
  if (cmd === 'status') {
    const P = rl(path.join(DIR, 'prospects.jsonl')); const supp = rd(path.join(DIR, 'suppression.json'), []);
    const ready = P.filter((p) => p.status === 'siap' && !supp.includes(p.wa));
    const ok = ready.filter((p, i) => !validateWaMessage(p.pesanPertama, { nama: p.nama, temuan: p.temuan, others: P.filter((x) => x !== p).map((x) => x.pesanPertama) }));
    return out({ jembatanJarvis: await bridge(), siap: ready.length, lolosAturan: ok.length, terkirimHariIni: s.sentToday, gerbang: canSendNow({ now: s.now, cfg: c, sentToday: s.sentToday, lastSentAtMs: s.lastSentAtMs, jitterMin: 0, settings: settings() }) });
  }
  if (cmd === 'test') {
    const wa = normalizeWa(arg); if (!wa) return out({ galat: 'pakai: test <nomor-WhatsApp-anda, mis. 0812...>' });
    const hb = await bridge(); if (hb?.status !== 'connected') return out({ galat: 'jembatan WhatsApp JARVIS tidak terhubung', hb });
    const r = await hermesSend(wa, 'Ini pesan uji dari sistem Mega Class Digital lewat WhatsApp JARVIS. Abaikan saja.');
    return out({ ...r, ke: wa });
  }
  if (cmd === 'send-due') {
    // Rem otomatis: 3 gagal kirim beruntun (tanpa satu pun sukses di antaranya) menghentikan pengiriman WhatsApp sampai besok; sinyal awal nomor bermasalah.
    { const led = readEntries(path.join(DIR, 'ledger.jsonl')).filter((e) => e.type === 'sent' || e.type === 'fail'); let k = 0; for (let i = led.length - 1; i >= 0 && led[i].type === 'fail' && dayKey(Date.parse(led[i].at)) === dayKey(s.now); i--) k++; if (k >= 3) return out({ terkirim: false, gerbang: { allow: false, code: 'rem-gagal-beruntun', reason: '3 gagal kirim beruntun hari ini; berhenti sampai besok' } }); }
    const gate = canSendNow({ now: s.now, cfg: c, sentToday: s.sentToday, lastSentAtMs: s.lastSentAtMs, settings: settings() });
    if (!gate.allow) return out({ terkirim: false, gerbang: gate });
    const hb = await bridge(); if (hb?.status !== 'connected') return out({ terkirim: false, galat: 'jembatan WhatsApp JARVIS tidak terhubung' });
    const f = path.join(DIR, 'prospects.jsonl'); const P = rl(f); const supp = rd(path.join(DIR, 'suppression.json'), []);
    const cand = P.filter((p) => p.status === 'siap' && !supp.includes(p.wa) && !validateWaMessage(p.pesanPertama, { nama: p.nama, temuan: p.temuan, others: P.filter((x) => x !== p).map((x) => x.pesanPertama) }))
      .sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)))[0];
    if (!cand) return out({ terkirim: false, alasan: 'tidak ada pesan siap yang lolos aturan' });
    const msg = greetNow(cand.pesanPertama, s.now); const r = await hermesSend(cand.wa, msg);
    if (!r.ok) { appendEntry(path.join(DIR, 'ledger.jsonl'), { type: 'fail', prospectId: cand.id, wa: cand.wa, detail: String(r.detail).slice(0, 200) }); return out({ terkirim: false, galat: r.detail, prospek: cand.nama }); }
    appendEntry(path.join(DIR, 'ledger.jsonl'), { type: 'sent', prospectId: cand.id, wa: cand.wa, receipt: r.receipt });
    fs.writeFileSync(f, P.map((p) => JSON.stringify(p.id === cand.id ? { ...p, status: 'terkirim', sentAt: new Date(s.now).toISOString(), pesanTerkirim: msg } : p)).join('\n') + '\n');
    return out({ terkirim: true, prospek: cand.nama, receipt: r.receipt });
  }
  out({ galat: 'perintah: status | test <nomor> | send-due' });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
