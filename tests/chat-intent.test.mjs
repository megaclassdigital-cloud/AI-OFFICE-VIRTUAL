import { describe, it, expect } from 'vitest';
import { classifyChatIntent } from '../scripts/owner-reply.mjs';

describe('classifyChatIntent: saran vs brief vs pertanyaan', () => {
  it('permintaan konten = brief (dimulai kode)', () => {
    expect(classifyChatIntent('Topiknya tentang robot humanoid yang trendnya buat fighting di amerika dan china. Untuk deadlinenya secepatnya')).toBe('brief');
    expect(classifyChatIntent('buatkan konten tentang humanoid china 1-2 hari terakhir')).toBe('brief');
    expect(classifyChatIntent('saya sedang tertarik kamu bahas humanoid. Cari trend humanoid 1-2 hari ini, boleh 3-4 konten')).toBe('brief');
  });
  it('pertanyaan tentang brief dijawab dari status, bukan membuat brief', () => {
    expect(classifyChatIntent('saya mau tanya, kamu udah buat brief topik humanoid blm? tentang robot')).toBe('brief-question');
    expect(classifyChatIntent('apakah udah dibuat brief tentang trend robotic humanoid yang saya request?')).toBe('brief-question');
  });
  it('saran/masukan = suggestion, tidak memulai apa pun', () => {
    expect(classifyChatIntent('setuju. Saya sarankan salah satu nama robotnya T800')).toBe('suggestion');
    expect(classifyChatIntent('manager, ada masukan untuk brief berikutnya: bahasanya gaya gen z')).toBe('suggestion');
  });
  it('lainnya / awalan manager: = obrolan biasa', () => {
    expect(classifyChatIntent('retry semua pekerjaan yang perlu keputusan')).toBe('other');
    expect(classifyChatIntent('manager: buatkan konten tentang AI')).toBe('other');
    expect(classifyChatIntent('')).toBe('other');
  });
});
