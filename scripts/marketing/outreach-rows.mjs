// outreach-rows.mjs — SATU sumber kebenaran untuk daftar outreach di admin: baris email + WhatsApp dibangun KODE dari berkas lokal yang sama dengan yang dipakai pengirim.
// Dikirim db-sync.mjs ke tabel marketing_outreach (upsert menurut key). Status "terkirim" hanya bila pengirim mencatatnya; "verified" bila pembaca kotak surat
// Outlook melihat suratnya di Item Terkirim (email-send.mjs verify). Tanpa LLM.
import fs from 'node:fs';
import path from 'node:path';
import { composeBody } from './email-core.mjs';

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const rl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** Murni: status basis data dari satu item antrean email. */
export function emailStatus(q) {
  if (q.status === 'terkirim') return q.replied ? 'dibalas' : 'terkirim';
  if (q.status === 'gagal-alamat') return 'alamat_gagal';
  if (q.status === 'batal') return 'dibatalkan';
  if (q.lastTry && q.lastTry.hasil && q.lastTry.hasil !== 'ok') return 'error';
  return q.scheduledAt ? 'terjadwal' : 'siap';
}

/** Murni: baris email dari antrean + slot sisa hari ini. */
export function emailRows({ queue, slotsLeft = [], settings = {} }) {
  let i = 0;
  return queue.map((q) => {
    const tahap = q.tahap ?? 1; const pending = q.status === 'siap';
    const scheduledAt = pending ? (slotsLeft[i++] ?? null) : null;
    return {
      key: `email:${q.to}:${tahap}`, channel: 'email', tahap, nama: q.nama ?? null, tujuan: q.to, subject: q.subject, body: composeBody(q.body, settings), temuan: q.temuan ?? null,
      status: emailStatus({ ...q, scheduledAt }), scheduled_at: iso(scheduledAt), sent_at: q.sentAt ?? null, via: q.via ?? null, verified: !!q.verifiedAt,
      last_error: q.lastTry && q.lastTry.hasil !== 'ok' ? `${q.lastTry.hasil}: ${q.lastTry.detail ?? ''}`.slice(0, 300) : null, replied: !!q.replied, reply_note: q.replyNote ?? null, created_at: q.addedAt ?? null,
    };
  });
}

/** Murni: baris WhatsApp dari prospek + ledger kirim. */
export function waRows({ prospects, ledger = [] }) {
  const sent = new Map(ledger.filter((e) => e.type === 'sent' && e.prospectId).map((e) => [e.prospectId, e]));
  return prospects.map((p) => {
    const s = sent.get(p.id);
    const status = p.status === 'dibalas' || p.replied ? 'dibalas' : s || p.status === 'terkirim' ? 'terkirim' : p.status === 'tolak' ? 'dibatalkan' : 'siap';
    return { key: `wa:${p.id}:1`, channel: 'whatsapp', tahap: 1, nama: p.nama ?? null, tujuan: p.wa, subject: null, body: p.pesanPertama ?? '', temuan: p.temuan ?? null,
      status, scheduled_at: null, sent_at: s?.at ?? null, via: s ? 'whatsapp' : null, verified: false, last_error: null, replied: status === 'dibalas', reply_note: p.replyNote ?? null, created_at: p.addedAt ?? null };
  });
}

/** I/O: semua baris dari berkas lokal di bawah root. */
export function buildOutreachRows(root, nowMs = Date.now()) {
  const E = path.join(root, 'workspace/marketing/email'); const C = path.join(root, 'workspace/marketing/coldreach');
  const settings = rd(path.join(root, 'workspace/marketing/outreach-settings.json'), {});
  const st = rd(path.join(E, 'state.json'), {}); const WIB = 420 * 60000; const day = new Date(nowMs + WIB).toISOString().slice(0, 10);
  const slots = st.slotsDay === day ? (st.slots ?? []) : []; const sentToday = rl(path.join(E, 'ledger.jsonl')).filter((e) => e.type === 'sent' && new Date(Date.parse(e.at) + WIB).toISOString().slice(0, 10) === day).length;
  const slotsLeft = slots.slice(Math.min(sentToday, slots.length));
  return [...emailRows({ queue: rl(path.join(E, 'queue.jsonl')), slotsLeft, settings }), ...waRows({ prospects: rl(path.join(C, 'prospects.jsonl')), ledger: rl(path.join(C, 'ledger.jsonl')) })];
}
