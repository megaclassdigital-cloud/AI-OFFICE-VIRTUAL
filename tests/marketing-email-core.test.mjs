import { describe, it, expect } from 'vitest';
import { openMarkets, planDaySlots, validateEmailDraftEn, composeBodyEn } from '../scripts/marketing/email-core.mjs';
import { applyOutcome, canSendEmailNow, composeBody, effectiveCap, planSlots, rampCap, validateEmailDraft } from '../scripts/marketing/email-core.mjs';
import { classify } from '../scripts/marketing/email-send.mjs';

const WIB = (d, h, m = 0) => Date.parse(`${d}T00:00:00Z`) + ((h * 60 + m) - 420) * 60000;
const ok = { email_aktif: true, email_pengirim: 'a@outlook.com', email_maks_per_hari: 50 };

describe('email-core', () => {
  it('tangga pemanasan naik menurut umur; tanpa startDate 0', () => {
    expect(rampCap(null, WIB('2026-11-20', 10))).toBe(0);
    expect(rampCap('2026-11-20', WIB('2026-11-20', 10))).toBe(5);
    expect(rampCap('2026-11-20', WIB('2026-11-24', 10))).toBe(8);
    expect(rampCap('2026-11-20', WIB('2026-12-12', 10))).toBe(30);
  });
  it('pengaturan admin hanya menurunkan batas; kesehatan memotong', () => {
    const now = WIB('2026-11-30', 10); // umur 10 hari => 18
    expect(effectiveCap({ startDate: '2026-11-20', nowMs: now, settings: { email_maks_per_hari: 100 } })).toBe(18);
    expect(effectiveCap({ startDate: '2026-11-20', nowMs: now, settings: { email_maks_per_hari: 4 } })).toBe(4);
    expect(effectiveCap({ startDate: '2026-11-20', nowMs: now, settings: { email_maks_per_hari: 8 }, state: { cutFactor: 0.5 } })).toBe(4);
    expect(effectiveCap({ startDate: '2026-11-20', nowMs: now, settings: { email_maks_per_hari: 0 } })).toBe(0);
  });
  it('blokir menjeda 24 jam dan memotong batas; throttle beruntun menjeda; ok memulihkan', () => {
    const now = WIB('2026-11-30', 10);
    const b = applyOutcome({}, 'block', now); expect(b.pausedUntilMs).toBe(now + 24 * 3600e3); expect(b.cutFactor).toBe(0.5);
    let s = {}; for (let i = 0; i < 3; i++) s = applyOutcome(s, 'throttle', now); expect(s.pausedUntilMs).toBeGreaterThan(now);
    expect(applyOutcome({ cutFactor: 0.5 }, 'ok', now).cutFactor).toBe(0.6);
    expect(applyOutcome({}, 'bounce', now).pausedUntilMs).toBe(0);
  });
  it('slot acak: jumlah n, dalam jendela, berjarak minimal 15 menit', () => {
    const now = WIB('2026-11-30', 8);
    for (let k = 0; k < 20; k++) {
      const s = planSlots({ nowMs: now, n: 8 }); expect(s).toHaveLength(8);
      for (let i = 1; i < s.length; i++) expect(s[i] - s[i - 1]).toBeGreaterThanOrEqual(15 * 60000);
      expect(s[0]).toBeGreaterThanOrEqual(WIB('2026-11-30', 9)); expect(s[7]).toBeLessThanOrEqual(WIB('2026-11-30', 16, 30) + 0);
    }
  });
  it('canSendEmailNow: gerbang berurutan', () => {
    const base = { nowMs: WIB('2026-11-30', 11), startDate: '2026-11-20', settings: ok, state: {}, sentToday: 0, lastSentAtMs: null, slots: [WIB('2026-11-30', 10)] };
    expect(canSendEmailNow(base).allow).toBe(true);
    expect(canSendEmailNow({ ...base, settings: { ...ok, email_aktif: false } }).code).toBe('dimatikan-admin');
    expect(canSendEmailNow({ ...base, startDate: null }).code).toBe('belum-login');
    expect(canSendEmailNow({ ...base, state: { pausedUntilMs: base.nowMs + 1 } }).code).toBe('dijeda');
    expect(canSendEmailNow({ ...base, nowMs: WIB('2026-11-30', 18) }).code).toBe('luar-jam');
    expect(canSendEmailNow({ ...base, sentToday: 18 }).code).toBe('batas-harian');
    expect(canSendEmailNow({ ...base, lastSentAtMs: base.nowMs - 5 * 60000 }).code).toBe('jeda');
    expect(canSendEmailNow({ ...base, slots: [WIB('2026-11-30', 14)] }).code).toBe('belum-giliran');
  });
  it('validateEmailDraft', () => {
    const body = 'Selamat siang Bapak/Ibu,\n\nPerkenalkan, saya Farrel dari Mega Class Digital. Mohon maaf mengganggu waktunya. Kami membantu klinik membuat website dan booking online.\n\nSaya sempat membuka situs Klinik A dan melihat jadwal diatur lewat WhatsApp. Kalau berkenan, boleh saya kirimkan contoh tampilannya?\n\nJika belum diperlukan, tidak apa-apa. Terima kasih atas waktunya.';
    const fu = 'Selamat siang Bapak/Ibu, saya Farrel dari Mega Class Digital. Satu contoh yang bisa kami buatkan untuk Klinik A: halaman booking dengan pilihan tanggal dan jam. Kalau berkenan, boleh saya kirimkan contoh tampilannya? Jika belum diperlukan, tidak apa-apa. Terima kasih atas waktunya.';
    const d = { to: 'x@klinik.id', subject: 'Situs klinik di ponsel', body, temuan: 'situs tidak mobile friendly di halaman utama' };
    expect(validateEmailDraft(d).ok).toBe(true);
    expect(validateEmailDraft({ ...d, body: body + ' https://x.id' }).ok).toBe(false);
    expect(validateEmailDraft({ ...d, body: body.replace('Mega Class Digital', 'kami') }).ok).toBe(false); // wajib menyebut merek
    expect(validateEmailDraft({ ...d, body: body.replace('?', '.') }).ok).toBe(false); // wajib tepat satu pertanyaan
    expect(validateEmailDraft({ ...d, body: body.replace('Kami membantu', 'Situs Anda keren banget. Kami membantu') }).alasan).toMatch(/pujian/);
    expect(validateEmailDraft({ ...d, body: body.replace('boleh saya kirimkan', 'mau saya bantu kirimkan') }).alasan).toMatch(/chatbot/);
    expect(validateEmailDraft({ ...d, body: body.replace('Selamat siang Bapak/Ibu,', 'Di situs Klinik A ada booking.') }).alasan).toMatch(/salam/);
    expect(validateEmailDraft({ ...d, body: body.replace('Mohon maaf mengganggu waktunya. ', '') }).alasan).toMatch(/maaf/);
    expect(validateEmailDraft({ ...d, body: body.replace('jadwal diatur lewat WhatsApp', 'jadwal masih manual lewat WhatsApp') }).alasan).toMatch(/netral/);
    expect(validateEmailDraft({ ...d, body: body.replace('Jika belum diperlukan, tidak apa-apa. ', '') }).alasan).toMatch(/menolak/);
    expect(validateEmailDraft({ ...d, subject: 'Mega Class Digital untuk klinik' }).ok).toBe(false); // subjek bermerek
    expect(validateEmailDraft({ ...d, body: body.replace('waktunya.', 'waktunya!') }).ok).toBe(false); // tanda khas AI
    expect(validateEmailDraft(d, { suppression: ['x@klinik.id'] }).ok).toBe(false);
    expect(validateEmailDraft({ ...d, subject: 'Re: halo semua' }).ok).toBe(false);
    const tanpaTawaran = 'Saya Farrel dari Mega Class Digital. Kemarin saya sempat menulis soal klinik Anda dan ingin memastikan pesannya sampai. Apakah ada orang lain yang sebaiknya saya hubungi mengenai hal ini?';
    expect(validateEmailDraft({ ...d, body: tanpaTawaran }, { tahap: 2 }).ok).toBe(false); // tanpa tawaran
    expect(validateEmailDraft({ ...d, body: fu }, { tahap: 2, existing: ['x@klinik.id'] }).ok).toBe(true); // tahap 2 boleh ke alamat yang sudah dihubungi
  });
  it('composeBody menambah tanda tangan bertaut website dan WhatsApp, tanpa STOP; classify Graph', () => {
    const out = composeBody('Isi', { tanda_tangan: 'Farrel, Mega Class', wa_nomor: '0898-7633-469' });
    expect(out).toMatch(/Farrel, Mega Class\nMega Class Digital\nhttps:\/\/megaclassdigital\.com\nWhatsApp: https:\/\/wa\.me\/62898/); expect(out).not.toMatch(/STOP/);
    expect(classify(202)).toBe('ok'); expect(classify(429)).toBe('throttle'); expect(classify(403, 'ErrorSendQuotaExceeded')).toBe('block'); expect(classify(400, 'ErrorInvalidRecipients')).toBe('bounce'); expect(classify(500, 'x')).toBe('error');
  });
});

describe('pasar dan jam emas', () => {
  it('jendela per pasar (WIB) dan akhir pekan penerima', () => {
    expect(openMarkets(WIB('2026-11-30', 10))).toEqual(['id']);        // Senin 10:00 WIB
    expect(openMarkets(WIB('2026-11-30', 16))).toEqual(['id', 'eu']);  // tumpang tindih ID dan EU
    expect(openMarkets(WIB('2026-11-30', 17))).toEqual(['eu']);        // 17:00 WIB = 11:00 CET
    expect(openMarkets(WIB('2026-11-30', 22))).toEqual(['us']);        // 22:00 WIB = 10:00 EST
    expect(openMarkets(WIB('2026-11-30', 19))).toEqual([]);
    expect(openMarkets(WIB('2026-11-29', 10))).toEqual([]);            // Minggu
  });
  it('planDaySlots membagi kuota 65/25/10 dan tiap slot di jendela pasarnya', () => {
    const now = WIB('2026-11-30', 8); const s = planDaySlots({ nowMs: now, n: 30 });
    expect(s).toHaveLength(30);
    expect(s.filter((x) => x.market === 'id')).toHaveLength(20); expect(s.filter((x) => x.market === 'eu')).toHaveLength(7); expect(s.filter((x) => x.market === 'us')).toHaveLength(3); // jendela US hanya muat 8 slot berjarak 20 menit: sisa ke ID
    for (const x of s.filter((y) => y.market === 'us')) { expect(x.t).toBeGreaterThanOrEqual(WIB('2026-11-30', 21)); expect(x.t).toBeLessThanOrEqual(WIB('2026-11-30', 23, 30)); }
  });
  it('email Inggris: valid lolos; DE/AT, jargon, pembuka basi, tanda seru ditolak; tanda tangan memuat cara berhenti', () => {
    const body = 'Hello,\n\nI am Farrel from Mega Class Digital. Apologies for the unexpected message. We help small studios build booking websites.\n\nI visited your website and noticed that bookings are arranged through Instagram messages. Would you like me to send a short example?\n\nIf not, no problem at all. Thank you for your time.';
    const d = { to: 'hello@studio.co.uk', subject: 'booking page at your studio', body, temuan: 'no online booking, only Instagram DM', market: 'eu' };
    expect(validateEmailDraft(d).ok).toBe(true);
    expect(validateEmailDraftEn({ ...d, to: 'info@firma.de' }).alasan).toMatch(/DE.AT/);
    expect(validateEmailDraftEn({ ...d, body: body.replace('I visited your website', 'I came across your website') }).ok).toBe(false);
    expect(validateEmailDraftEn({ ...d, body: body + ' Seamless!' }).ok).toBe(false);
    expect(composeBodyEn(body, {})).toMatch(/Reply "no"/);
  });
});
