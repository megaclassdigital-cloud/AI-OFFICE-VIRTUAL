// Test validator skema bersama (schemas/validate.mjs) — F1.0b.
//
// Setiap skema di schemas/ wajib punya: satu contoh valid dan minimal DUA kasus invalid yang
// ditolak dengan alasan yang benar. Test pelindung di bawah menggagalkan build bila ada skema baru
// tanpa kasus uji, jadi aturan "minimal 2 kasus invalid per skema" tidak bisa dilupakan.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { validate, assertValid, SchemaError, SCHEMA_NAMES } from '../schemas/validate.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const sha = (c) => c.repeat(64);

const candidate = (n) => ({
  id: `c${String(n).padStart(2, '0')}`,
  title: `Judul berita AI nomor ${n} dari sumber`,
  summary: 'Ringkasan berbahasa Indonesia yang netral dan cukup panjang untuk lolos batas minimal empat puluh karakter.',
  url: `https://example.com/berita-${n}`,
  published_at: '2026-10-07',
  source_name: 'Associated Press',
});

const slide = (i, role = 'point') => ({ index: i, role, heading: `Judul slide ${i}`, body: 'Isi slide yang singkat.' });
const designSlide = (i) => ({ index: i, template: 'point', slots: { heading: `Judul ${i}`, body: 'Isi.' } });
const okCheck = { ok: true };

/** Contoh VALID per skema. */
const valid = {
  'research-output': {
    generatedAt: '2026-10-08T01:00:00Z',
    windowDays: 7,
    candidates: [1, 2, 3, 4, 5].map(candidate),
  },
  'verification-result': {
    verifiedAt: '2026-10-08T01:05:00Z',
    windowDays: 7,
    results: [
      {
        candidateId: 'c01',
        url: 'https://example.com/berita-1',
        status: 'verified',
        checks: { urlReachable: { ok: true, httpStatus: 200 }, dateWithinWindow: { ok: true, ageDays: 1 } },
      },
    ],
  },
  carousel: {
    createdAt: '2026-10-08T01:10:00Z',
    topic: 'California batasi AI menilai pekerja',
    angle: 'Relevan untuk pekerja Indonesia yang bekerja untuk perusahaan global.',
    slides: [slide(1, 'hook'), slide(2), slide(3), slide(4), slide(5), slide(6, 'cta')],
    caption: 'California membatasi penggunaan AI untuk menilai emosi pekerja. Apa artinya buat kita? Simak slide berikut.',
    hashtags: ['#AI', '#Teknologi', '#EdukasiAI'],
    sources: [{ candidateId: 'c01', url: 'https://example.com/berita-1', source_name: 'Associated Press' }],
  },
  'carousel-design': {
    createdAt: '2026-10-08T01:15:00Z',
    brand: 'edukasiai',
    canvas: { width: 1080, height: 1350 },
    slides: [1, 2, 3, 4, 5, 6].map(designSlide),
  },
  'visual-qa': {
    renderedAt: '2026-10-08T01:20:00Z',
    renderer: { engine: 'playwright-chromium', version: '1.56.0' },
    canvas: { width: 1080, height: 1350 },
    slideCount: 1,
    pngCount: 1,
    passed: true,
    slides: [
      {
        index: 1,
        file: 'slide-01.png',
        passed: true,
        checks: { dimensions: okCheck, noOverflow: okCheck, minFontSize: okCheck, contrast: okCheck, slotLimits: okCheck },
      },
    ],
  },
  'topic-selection': {
    selectedAt: '2026-10-08T01:30:00Z',
    ranking: [
      { candidateId: 'c01', scores: { relevance: 4, novelty: 5, impact: 4 } },
      { candidateId: 'c02', scores: { relevance: 3, novelty: 3, impact: 3 }, note: 'Kurang konkret' },
    ],
    selected: { candidateId: 'c01', reason: 'Skor tertinggi (13) dan langsung relevan untuk pekerja Indonesia di perusahaan global.' },
  },
  'approval-record': {
    schema_version: 1,
    record_id: '0b0e7c38-6a35-4a9e-9d6e-3f5b2b1f4c11',
    issue_id: '67395162-13fc-4811-aea6-5085c34b59b6',
    issue_identifier: 'EDU-12',
    decision: 'approved',
    decided_at: '2026-10-08T02:00:00Z',
    decided_by: 'owner',
    content_hash: {
      algorithm: 'sha256',
      combined: sha('a'),
      text: sha('b'),
      files: [{ path: 'slide-01.png', sha256: sha('c') }],
    },
  },
  'engagement-snapshot': {
    content: 'EDU-281', platform: 'tiktok', window: '24h', postedAt: '2026-11-04T07:52:07.000Z', capturedAt: '2026-11-05T07:55:00.000Z', source: 'tiktok-studio', status: 'ok',
    metrics: { views: 1200, likes: 34, comments: 2, shares: 1, saves: 5, profileVisits: 18, followersDelta: 3 },
    topComments: ['Pakai yang mana ya?'], evidenceDir: 'workspace/agent/engagement/evidence/EDU-281/tiktok/24h', note: 'contoh',
  },
  'engagement-comment': {
    id: 'db704946c656af6a', platform: 'tiktok', content: 'EDU-449', post: { key: 'tt:google mengumumkan', title: 'Google mengumumkan bahwa sekolah K-12', url: null },
    nickname: 'blackzero0702', text: 'link kelasnya dimana kak?', likes: 0, ago: '44m ago', commentedAt: '2026-11-05T07:36:00.000Z',
    kind: 'minat', signals: ['link'], needsOwner: true, own: false, capturedAt: '2026-11-05T08:20:00.000Z',
  },
  'megaclass-plan': {
    id: 'MC-001', week: '2026-W46', platforms: ['instagram', 'tiktok'], funnel: 'tofu', segment: 'kontraktor-bangunan', angle: 'biaya-sebenarnya', format: 'video-faceless', style: 'edukasi', cta: 'follow',
    hypothesis: 'Kami yakin cerita biaya website sebenarnya menghasilkan simpan lebih banyak karena pemilik usaha takut dibohongi harga.', experiment: { id: 'uji-segmen-01', variable: 'segment' }, status: 'rencana',
  },
  'megaclass-brief': {
    id: 'MC-001', hook: 'Website Rp3 juta vs Rp30 juta: apa bedanya sebenarnya?', story: ['Pemilik usaha bingung membandingkan penawaran website.', 'Dua penawaran terlihat sama tetapi hasilnya berbeda jauh.', 'Yang menentukan adalah proses dan kecepatan halaman.'], proof: { source: 'studi-kasus', ref: 'Hino Profile' }, cta: 'follow',
    video: { scenes: [{ narration: 'Dua penawaran website, harganya jauh berbeda.', visual: 'Dua kartu harga di layar', seconds: 4 }, { narration: 'Bedanya bukan di tampilan saja.', visual: 'Teks besar perbandingan', seconds: 4 }, { narration: 'Ikuti untuk cara membacanya.', visual: 'Ajakan ikuti', seconds: 3 }] }, design: { headline: 'Rp3 juta vs Rp30 juta', points: ['Proses', 'Kecepatan'] },
  },
  'megaclass-lead': { id: '0123456789abcdef', at: '2026-11-06T03:00:00.000Z', platform: 'tiktok', content: 'MC-001', segment: 'kontraktor-bangunan', outcome: 'ngobrol', note: 'minta contoh company profile' },
};

const fx = (f) => JSON.parse(readFileSync(new URL(`../fixtures/megaclass/${f}`, import.meta.url), 'utf8'));
valid['megaclass-design'] = fx('design-video.json');
valid['megaclass-storyboard'] = fx('storyboard.json');

valid['asset-requests'] = { requests: [{ slide: 1, file: 'openai-logo.png', kind: 'brand', brand: 'OpenAI', query: 'OpenAI official logo transparent background' }] };

/** Kasus INVALID per skema: [nama, fungsi pengubah, potongan pesan/kata kunci yang harus muncul]. */
const invalid = {
  'research-output': [
    ['hanya 4 kandidat (minimal 5)', (d) => d.candidates.pop(), /fewer than 5 items|minItems/],
    ['URL bukan https', (d) => (d.candidates[0].url = 'http://example.com/x'), /pattern/],
    ['properti tidak dikenal di kandidat', (d) => (d.candidates[0].html = '<b>x</b>'), /tidak dikenal "html"/],
    ['id kandidat tidak sesuai pola', (d) => (d.candidates[0].id = 'kandidat-1'), /pattern/],
  ],
  'verification-result': [
    ['rejected tanpa alasan', (d) => Object.assign(d.results[0], { status: 'rejected' }), /required property 'reason'|reason/],
    ['rejected dengan alasan hanya spasi', (d) => Object.assign(d.results[0], { status: 'rejected', reason: '   ' }), /pattern/],
    ['status di luar enum', (d) => (d.results[0].status = 'mungkin'), /allowed values|enum/],
    ['cek urlReachable hilang', (d) => delete d.results[0].checks.urlReachable, /urlReachable/],
  ],
  carousel: [
    ['hanya 5 slide (minimal 6)', (d) => d.slides.pop(), /fewer than 6 items|minItems/],
    ['11 slide (maksimal 10)', (d) => { for (let i = 7; i <= 11; i++) d.slides.push(slide(i)); }, /more than 10 items|maxItems/],
    ['hashtag tanpa #', (d) => (d.hashtags[0] = 'AI'), /pattern/],
    ['sumber tanpa url', (d) => delete d.sources[0].url, /required property 'url'|url/],
    ['peran slide di luar enum', (d) => (d.slides[0].role = 'banner'), /allowed values|enum/],
  ],
  'carousel-design': [
    ['kanvas bukan 1080x1350', (d) => (d.canvas.height = 1080), /must be equal to constant|const/],
    ['template di luar enum (Designer tidak boleh mengarang)', (d) => (d.slides[0].template = 'hero'), /allowed values|enum/],
    ['properti HTML bebas ditolak', (d) => (d.slides[0].html = '<div>bebas</div>'), /tidak dikenal "html"/],
    ['slot kosong', (d) => (d.slides[0].slots = {}), /fewer than 1 items|minProperties|NOT have fewer/],
  ],
  'visual-qa': [
    ['cek contrast hilang', (d) => delete d.slides[0].checks.contrast, /contrast/],
    ['passed bukan boolean', (d) => (d.passed = 'ya'), /must be boolean/],
    ['properti tidak dikenal di cek', (d) => (d.slides[0].checks.noOverflow.rahasia = 1), /tidak dikenal "rahasia"/],
  ],
  'topic-selection': [
    ['alasan kosong', (d) => (d.selected.reason = ''), /fewer than 20|minLength/],
    ['alasan hanya spasi', (d) => (d.selected.reason = ' '.repeat(30)), /pattern/],
    ['skor di luar 1-5', (d) => (d.ranking[0].scores.impact = 6), /must be <= 5|maximum/],
    ['skor pecahan', (d) => (d.ranking[0].scores.novelty = 3.5), /must be integer/],
    ['kriteria skor hilang', (d) => delete d.ranking[1].scores.relevance, /relevance/],
    ['properti total diisi LLM ditolak', (d) => (d.ranking[0].total = 15), /tidak dikenal "total"/],
  ],
  'asset-requests': [
    ['kind di luar enum', (d) => (d.requests[0].kind = 'ilustrasi'), /allowed values|enum/],
    ['nama berkas bukan gambar', (d) => (d.requests[0].file = 'logo.exe'), /pattern/],
    ['daftar permintaan kosong', (d) => (d.requests = []), /fewer than 1 items|minItems/],
    ['properti tidak dikenal', (d) => (d.requests[0].html = '<b>x</b>'), /tidak dikenal "html"/],
  ],
  'approval-record': [
    ['diputuskan oleh agent (bukan owner)', (d) => (d.decided_by = 'agent'), /must be equal to constant|const/],
    ['rejected tanpa catatan', (d) => (d.decision = 'rejected'), /required property 'note'|note/],
    ['rejected dengan catatan hanya spasi', (d) => { d.decision = 'rejected'; d.note = '   '; }, /pattern/],
    ['hash bukan 64 heksadesimal', (d) => (d.content_hash.combined = 'abc123'), /pattern/],
    ['daftar file hash kosong', (d) => (d.content_hash.files = []), /fewer than 1 items|minItems/],
    ['schema_version bukan 1', (d) => (d.schema_version = 2), /must be equal to constant|const/],
    ['issue_identifier tidak sesuai pola', (d) => (d.issue_identifier = 'edu12'), /pattern/],
  ],
  'engagement-snapshot': [
    ['window di luar enum', (d) => (d.window = '30d'), /allowed values|enum/],
    ['status ok tetapi views null (angka tidak boleh ditebak)', (d) => (d.metrics.views = null), /must be integer|type/],
    ['angka negatif', (d) => (d.metrics.likes = -1), /must be >= 0|minimum/],
    ['properti tidak dikenal', (d) => (d.engagement = 9), /tidak dikenal "engagement"/],
    ['konten bukan EDU-n', (d) => (d.content = 'X-1'), /pattern/],
  ],
  'engagement-comment': [
    ['jenis di luar enum', (d) => (d.kind = 'ngawur'), /allowed values|enum/],
    ['id bukan 16 heksadesimal', (d) => (d.id = 'xyz'), /pattern/],
    ['teks komentar kosong', (d) => (d.text = ''), /fewer than 1|minLength|at least/],
    ['properti tidak dikenal', (d) => (d.foto = 'x.png'), /tidak dikenal "foto"/],
  ],
  'megaclass-plan': [
    ['funnel di luar enum', (d) => (d.funnel = 'ngawur'), /allowed values|enum/],
    ['kode bukan MC-n', (d) => (d.id = 'EDU-1'), /pattern/],
    ['hipotesis terlalu pendek', (d) => (d.hypothesis = 'bagus'), /fewer than 30|minLength|at least/],
    ['properti tidak dikenal', (d) => (d.warna = 'x'), /tidak dikenal "warna"/],
  ],
  'megaclass-brief': [
    ['hook terlalu pendek', (d) => (d.hook = 'halo'), /fewer than 10|minLength|at least/],
    ['sumber bukti di luar enum', (d) => (d.proof.source = 'katanya'), /allowed values|enum/],
    ['adegan kurang dari 3', (d) => (d.video.scenes = d.video.scenes.slice(0, 2)), /fewer than 3|minItems|at least/],
    ['properti tidak dikenal', (d) => (d.warna = 'x'), /tidak dikenal "warna"/],
  ],
  'megaclass-design': [
    ['varian warna di luar enum', (d) => (d.colorVariant = 'ngawur'), /allowed values|enum/],
    ['properti tidak dikenal', (d) => (d.warna = 'x'), /tidak dikenal "warna"/],
  ],
  'megaclass-storyboard': [
    ['tipe adegan di luar enum', (d) => (d.scenes[0].type = 'aneh'), /allowed values|enum/],
    ['properti tidak dikenal', (d) => (d.warna = 'x'), /tidak dikenal "warna"/],
  ],
  'megaclass-lead': [
    ['hasil di luar enum', (d) => (d.outcome = 'kaya-raya'), /allowed values|enum/],
    ['id bukan 16 heksadesimal', (d) => (d.id = 'xyz'), /pattern/],
    ['properti tidak dikenal', (d) => (d.telepon = '08'), /tidak dikenal "telepon"/],
  ],
};

describe('pelindung cakupan', () => {
  it('setiap skema di schemas/ punya contoh valid dan minimal 2 kasus invalid', () => {
    for (const name of SCHEMA_NAMES) {
      expect(valid[name], `skema "${name}" belum punya contoh valid di tests/schemas.test.mjs`).toBeDefined();
      expect(invalid[name]?.length ?? 0, `skema "${name}" butuh minimal 2 kasus invalid`).toBeGreaterThanOrEqual(2);
    }
  });

  it('daftar skema yang diharapkan tidak berkurang', () => {
    expect(SCHEMA_NAMES).toEqual(
      expect.arrayContaining(['approval-record', 'carousel', 'carousel-design', 'research-output', 'verification-result', 'visual-qa'])
    );
  });
});

for (const name of SCHEMA_NAMES) {
  describe(`skema ${name}`, () => {
    it('contoh valid diterima', () => {
      const r = validate(name, clone(valid[name]));
      expect(r.errors).toEqual([]);
      expect(r.ok).toBe(true);
    });

    for (const [label, mutate, expected] of invalid[name] ?? []) {
      it(`menolak: ${label}`, () => {
        const data = clone(valid[name]);
        mutate(data);
        const r = validate(name, data);
        expect(r.ok).toBe(false);
        expect(r.errors.length).toBeGreaterThan(0);
        const text = r.errors.map((e) => `${e.keyword} ${e.path} ${e.message}`).join(' | ');
        expect(text).toMatch(expected);
      });
    }
  });
}

describe('API validator', () => {
  it('assertValid melempar SchemaError berisi jalur kesalahan', () => {
    const bad = clone(valid.carousel);
    bad.slides.pop();
    let err;
    try {
      assertValid('carousel', bad);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SchemaError);
    expect(err.schemaName).toBe('carousel');
    expect(err.errors[0].path).toBe('/slides');
    expect(err.message).toMatch(/carousel/);
  });

  it('assertValid mengembalikan data yang sama bila valid', () => {
    const d = clone(valid['approval-record']);
    expect(assertValid('approval-record', d)).toBe(d);
  });

  it('nama skema tidak dikenal melempar galat yang menyebut daftar skema', () => {
    expect(() => validate('tidak-ada', {})).toThrow(/Skema tidak dikenal.*approval-record/);
  });

  it('melaporkan banyak kesalahan sekaligus (allErrors)', () => {
    const bad = clone(valid['approval-record']);
    bad.decided_by = 'agent';
    bad.content_hash.combined = 'x';
    bad.issue_identifier = 'salah';
    const r = validate('approval-record', bad);
    expect(r.errors.length).toBeGreaterThanOrEqual(3);
  });
});
