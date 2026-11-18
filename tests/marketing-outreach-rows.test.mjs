import { describe, it, expect } from 'vitest';
import { emailRows, emailStatus, waRows } from '../scripts/marketing/outreach-rows.mjs';

const settings = { tanda_tangan: 'Farrel', wa_nomor: '628987633469' };
describe('outreach-rows', () => {
  it('status email', () => {
    expect(emailStatus({ status: 'terkirim' })).toBe('terkirim'); expect(emailStatus({ status: 'terkirim', replied: true })).toBe('dibalas');
    expect(emailStatus({ status: 'siap', lastTry: { hasil: 'error' } })).toBe('error'); expect(emailStatus({ status: 'siap', scheduledAt: 1 })).toBe('terjadwal');
    expect(emailStatus({ status: 'gagal-alamat' })).toBe('alamat_gagal'); expect(emailStatus({ status: 'siap' })).toBe('siap');
  });
  it('baris email: slot dipetakan ke yang siap, isi memuat tanda tangan + tautan, waktu kirim nyata', () => {
    const queue = [
      { to: 'a@x.id', subject: 'S1', body: 'Isi 1', status: 'terkirim', sentAt: '2026-11-18T08:00:00Z', via: 'outlook', verifiedAt: '2026-11-18T08:30:00Z', addedAt: 'x' },
      { to: 'b@x.id', subject: 'S2', body: 'Isi 2', status: 'siap' }, { to: 'c@x.id', subject: 'S3', body: 'Isi 3', status: 'siap', tahap: 2, lastTry: { hasil: 'error', detail: 'lambat' } },
    ];
    const r = emailRows({ queue, slotsLeft: [Date.parse('2026-11-18T09:00:00Z')], settings });
    expect(r[0]).toMatchObject({ key: 'email:a@x.id:1', status: 'terkirim', verified: true, sent_at: '2026-11-18T08:00:00Z', via: 'outlook' });
    expect(r[1]).toMatchObject({ status: 'terjadwal', scheduled_at: '2026-11-18T09:00:00.000Z' }); expect(r[1].body).toMatch(/megaclassdigital\.com[\s\S]*wa\.me\/628987633469/);
    expect(r[2]).toMatchObject({ key: 'email:c@x.id:2', tahap: 2, status: 'error' }); expect(r[2].last_error).toMatch(/lambat/);
  });
  it('baris WhatsApp: waktu kirim dari ledger', () => {
    const r = waRows({ prospects: [{ id: 'p1', nama: 'N', wa: '628111', pesanPertama: 'Halo', temuan: 't', status: 'siap' }, { id: 'p2', nama: 'M', wa: '628222', pesanPertama: 'Hi', status: 'siap' }], ledger: [{ type: 'sent', prospectId: 'p2', at: '2026-11-18T05:00:00Z' }] });
    expect(r[0]).toMatchObject({ key: 'wa:p1:1', channel: 'whatsapp', status: 'siap', sent_at: null }); expect(r[1]).toMatchObject({ status: 'terkirim', sent_at: '2026-11-18T05:00:00Z', via: 'whatsapp' });
  });
});
