import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { RULES, RULE_IDS, timePhraseErrors, footerSourceErrors } from '../scripts/quality-rules.mjs';

const templates = { 'hero-cover': { slots: { headline: {}, source: {} } }, cta: { slots: { heading: {} } } };

describe('standar mutu bersama: R-WAKTU', () => {
  it('menangkap frasa kaku di heading/body carousel (kasus EDU-295: "MINGGU INI" di headline)', () => {
    const carousel = { slides: [{ index: 1, heading: 'Anthropic ajukan IPO minggu ini', body: 'Isi netral.' }, { index: 2, heading: 'Aman', body: 'Berita terbaru soal revenue.' }] };
    const e = timePhraseErrors({ carousel });
    expect(e).toHaveLength(2);
    expect(e[0]).toMatch(/^slide 1: \[R-WAKTU\] heading .*"minggu ini"/); expect(e[1]).toMatch(/^slide 2: \[R-WAKTU\] body .*"terbaru"/);
  });
  it('menangkap frasa kaku yang DITAMBAHKAN Designer di slot headline, tetapi tidak menandai kicker/source/ikon', () => {
    const design = { slides: [{ index: 1, slots: { headline: 'ANTHROPIC AJUKAN IPO $16,3 MINGGU INI', kicker: 'AI MINGGU INI', source: 'Sumber: 48 jam Media', s1Icon: 'terbaru' } }] };
    const e = timePhraseErrors({ design });
    expect(e).toHaveLength(1); expect(e[0]).toContain('slide 1: [R-WAKTU] slot headline');
  });
  it('"hari ini" dan kata lain yang wajar tidak ditandai', () => {
    expect(timePhraseErrors({ carousel: { slides: [{ index: 1, heading: 'Diumumkan hari ini', body: 'Rilis barunya cepat.' }] } })).toEqual([]);
  });
});

describe('standar mutu bersama: R-SUMBER', () => {
  it('slide dengan template ber-slot source wajib mengisinya (kasus EDU-124 slide 4 dan 7)', () => {
    const design = { slides: [{ index: 1, template: 'hero-cover', slots: { headline: 'x', source: 'Sumber: CNN' } }, { index: 2, template: 'hero-cover', slots: { headline: 'y' } }, { index: 3, template: 'hero-cover', slots: { headline: 'z', source: '  ' } }, { index: 4, template: 'cta', slots: { heading: 'c' } }] };
    const e = footerSourceErrors({ design, templates });
    expect(e).toHaveLength(2); expect(e[0]).toMatch(/^slide 2: \[R-SUMBER\]/); expect(e[1]).toMatch(/^slide 3: \[R-SUMBER\]/);
  });
});

describe('katalog aturan sejajar di semua agent', () => {
  it('setiap ID aturan unik dan tercantum di instruksi Copywriter, Designer, dan QA', () => {
    expect(new Set(RULE_IDS).size).toBe(RULES.length);
    for (const agent of ['copywriter', 'designer', 'qa']) {
      const md = readFileSync(new URL(`../divisions/edukasiai/agents/${agent}.md`, import.meta.url), 'utf8');
      for (const id of RULE_IDS) expect(md, `${agent}.md memuat ${id}`).toContain(id);
    }
  });
});
