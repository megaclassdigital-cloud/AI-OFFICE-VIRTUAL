import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIENCE_TELLS } from '../scripts/slop-check.mjs';

const root = join(import.meta.dirname, '..', 'divisions', 'megaclassdigital');
const roles = ['manager', 'researcher', 'scriptwriter', 'video-editor', 'designer', 'qa'];
const read = (p) => readFileSync(join(root, p), 'utf8');

describe('konsistensi aturan divisi Mega Class', () => {
  it('peta aturan-divisi dan skill bersama ada', () => {
    for (const s of ['aturan-divisi', 'bahasa-audiens', 'anti-slop-design', 'pelajaran-kegagalan', 'poster-referensi']) {
      expect(existsSync(join(root, 'skills', s, 'SKILL.md')), s).toBe(true);
    }
  });

  it.each(roles)('dokumen peran %s menunjuk ke peta aturan tunggal', (r) => {
    const t = read(`agents/${r}.md`);
    expect(t).toMatch(/aturan-divisi/);
    expect(t).toMatch(/bahasa-audiens/);
    expect(t).toMatch(/KEGAGALAN-AGEN/);
  });

  it.each(roles)('dokumen peran %s tidak mengajarkan frasa terlarang', (r) => {
    const t = read(`agents/${r}.md`);
    // contoh di dokumen disalin mentah oleh agen (insiden L16)
    expect(t).not.toMatch(/Follow sekarang biar tidak ketinggalan/i);
    expect(t).not.toMatch(/bisnis Anda/);
    const hits = AUDIENCE_TELLS.map(([re]) => t.match(re)?.[0]).filter(Boolean);
    // frasa terlarang boleh muncul hanya dalam daftar larangan; contoh JSON/kalimat siap-salin tidak
    for (const h of hits) {
      const line = t.split(/\r?\n/).find((l) => l.includes(h)) ?? '';
      expect(line, `"${h}" muncul di baris yang bukan larangan`).toMatch(/jangan|dilarang|larang|hindari|bukan|tanpa|ganti|padanan|tolak|tidak boleh|menolak|ditolak|=/i);
    }
  });
});
