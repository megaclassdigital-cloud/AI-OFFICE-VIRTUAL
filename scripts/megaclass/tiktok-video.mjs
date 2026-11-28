// tiktok-video.mjs — alur unggah VIDEO ke TikTok Studio web untuk Mega Class (sejalan dengan scripts/autopost/tiktok.mjs yang untuk foto).
// Dry-run berhenti sebelum Post dan membuang unggahan. Semua klik berpagar assertClickAllowed. Selektor mengikuti antarmuka TikTok Studio berbahasa Inggris
// (kolom deskripsi editor Draft.js; tombol Post / Discard); bila antarmuka berubah, alur berhenti dengan StepError SEBELUM Post.
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { assertClickAllowed } from '../autopost/guards.mjs';
import { StepError } from '../autopost/instagram.mjs';
import { UPLOAD_URL, SENT_RE, SENT_URL_RE, discardUpload, checkTikTokListing, listingNote } from '../autopost/tiktok.mjs';

const MODAL_CONTINUE_RE = /^(Post now|Post anyway|Continue)$/i;
function makeKit({ page, evidenceDir, dryRun, log }) {
  const click = async (loc, label, { allowFinal = false } = {}) => { assertClickAllowed(label, { dryRun, allowFinal }); log(`klik: ${label}`); await loc.first().click({ timeout: 15000 }); };
  const shot = async (name) => { await page.screenshot({ path: path.join(evidenceDir, `${name}.png`) }).catch(() => {}); };
  return { click, shot };
}

export async function prepareTikTokVideo({ page, pkg, evidenceDir, dryRun, log = () => {} }) {
  mkdirSync(evidenceDir, { recursive: true });
  const kit = makeKit({ page, evidenceDir, dryRun, log });
  let step = 'awal';
  const fail = (e) => (e instanceof StepError ? e : new StepError(step, String(e.message).split('\n')[0].slice(0, 240)));
  try {
    step = 'halaman';
    if (!/tiktokstudio\/upload/.test(page.url())) await page.goto(UPLOAD_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    if (/\/login|\/signup/.test(page.url())) throw new StepError(step, 'TikTok meminta login; jalankan social-login.mjs --brand megaclass --platform tiktok');
    step = 'unggah video';
    const input = page.locator('input[type=file]').first();
    await input.waitFor({ state: 'attached', timeout: 60000 }).catch(() => { throw new StepError(step, 'input unggah video tidak muncul'); });
    // Sisa unggahan gagal sebelumnya ("A video you were editing wasn't saved") membuat tombol unggah berputar terus dan setInputFiles timeout (15-17 Nov 2026): buang draf lama dulu.
    const stale = page.getByText(/video you were editing wasn.t saved/i);
    if (await stale.count().catch(() => 0)) {
      log('draf lama terdeteksi; klik Discard');
      await kit.click(page.getByRole('button', { name: /^Discard$/i }), 'Discard (draf lama)').catch(() => {});
      await page.waitForTimeout(2500);
      const conf = page.locator('div[role=dialog], div[class*=modal]').getByRole('button', { name: /^Discard$/i });
      if (await conf.count().catch(() => 0)) await kit.click(conf, 'Discard (konfirmasi)').catch(() => {});
      await page.waitForTimeout(2500);
    }
    await input.setInputFiles(pkg.video.path, { timeout: 120000 });
    const t0 = Date.now(); let ok = false;
    while (Date.now() - t0 < 240000) {
      const text = await page.evaluate(() => document.body.innerText).catch(() => '');
      if (/uploaded|upload complete|100%/i.test(text) && (await page.locator('.public-DraftEditor-content').count())) { ok = true; break; }
      if (/couldn.t upload|upload failed|unsupported|invalid/i.test(text)) throw new StepError(step, 'TikTok menolak berkas video: ' + (text.match(/(couldn.t upload|upload failed|unsupported|invalid)[^\n]{0,80}/i)?.[0] ?? ''));
      await page.waitForTimeout(2500);
    }
    if (!ok) throw new StepError(step, 'unggahan video tidak selesai dalam 240 dtk');
    await kit.shot('01-video-terunggah');

    step = 'isi deskripsi';
    // Dialog "Turn on automatic content checks?" menutupi editor (TikTok, 17 Nov 2026): tutup dengan Cancel agar pengaturan akun tidak berubah.
    // Modal apa pun yang menutupi editor (struktur DOM-nya berubah-ubah; dry-run 17 Nov 11:28 layar redup tapi dialog tak cocok selektor lama): coba tombol penolak umum, lalu Escape.
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(1500);
      const dismiss = page.getByRole('button', { name: /^(Cancel|Not now|Maybe later|Got it|Skip|Dismiss)$/i });
      if (!(await dismiss.count().catch(() => 0))) break;
      log(`menutup modal: ${(await dismiss.first().innerText().catch(() => '?')).trim()}`);
      await dismiss.first().click({ timeout: 5000, force: true }).catch(() => {}); await page.waitForTimeout(1000);
    }
    await page.keyboard.press('Escape').catch(() => {});
    await kit.shot('01b-sebelum-isi');
    await page.screenshot({ path: path.join(evidenceDir, 'teks-halaman.png') }).catch(() => {});
    await page.evaluate(() => document.body.innerText).then((t) => import('node:fs').then((fs) => fs.writeFileSync(path.join(evidenceDir, 'teks-halaman.txt'), String(t).slice(0, 4000)))).catch(() => {});
    const editor = page.locator('.public-DraftEditor-content').first();
    await editor.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); // buang teks bawaan (nama berkas)
    await page.keyboard.insertText(pkg.captionFull); await page.waitForTimeout(1500);
    const typed = (await editor.innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (!typed.includes(pkg.captionFull.replace(/\s+/g, ' ').slice(0, 40))) throw new StepError(step, 'deskripsi yang terisi tidak cocok dengan paket');
    await page.keyboard.press('Escape').catch(() => {});
    const neutral = page.getByText(/^Details$/).first();
    if (await neutral.count()) await kit.click(neutral, 'Details (tutup saran hashtag)').catch(() => {});
    await page.waitForTimeout(800);

    step = 'tombol Post';
    const post = page.getByRole('button', { name: /^Post$/ });
    try { await post.first().waitFor({ state: 'visible', timeout: 15000 }); } catch { throw new StepError(step, 'tombol "Post" tidak ada'); }
    await kit.shot('02-formulir-terisi');
    return { kit, post };
  } catch (e) { await kit.shot('galat').catch(() => {}); throw fail(e); }
}

export async function dryRunTikTokVideo({ page, pkg, evidenceDir, log = () => {} }) {
  let prep = null;
  try { prep = await prepareTikTokVideo({ page, pkg, evidenceDir, dryRun: true, log }); return { ok: true, stoppedBefore: 'Post', captionChars: pkg.captionFull.length, evidenceDir }; }
  finally { await discardUpload({ page, kit: prep?.kit ?? makeKit({ page, evidenceDir, dryRun: true, log }), log }); }
}

export async function postTikTokVideo({ page, pkg, evidenceDir, log = () => {}, onBeforeShare = async () => {} }) {
  let prep = null; let clicked = false;
  try {
    prep = await prepareTikTokVideo({ page, pkg, evidenceDir, dryRun: false, log });
    await onBeforeShare();
    await prep.kit.click(prep.post, 'Post', { allowFinal: true }); clicked = true;
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      if (SENT_URL_RE.test(page.url()) || (await page.getByText(SENT_RE).count().catch(() => 0))) {
        log('TikTok mengonfirmasi: video terkirim');
        const check = await checkTikTokListing({ page, title: pkg.captionFull }).catch(() => null);
        await prep.kit.shot('03-terkirim'); const note = listingNote(check); if (note) log(`peringatan: ${note}`);
        return { status: 'diposting', evidenceDir, ...(note ? { note } : {}) };
      }
      const modal = page.locator('div[role=dialog], div[class*=modal]').getByRole('button', { name: MODAL_CONTINUE_RE });
      if (await modal.count().catch(() => 0)) await prep.kit.click(modal, (await modal.first().innerText().catch(() => 'Continue')).trim(), { allowFinal: true });
      await page.waitForTimeout(2000);
    }
    await prep.kit.shot('03-hasil-tidak-pasti');
    return { status: 'tidak_pasti', reason: 'konfirmasi terkirim tidak muncul dalam 120 detik setelah Post', evidenceDir };
  } finally { if (!clicked) await discardUpload({ page, kit: prep?.kit ?? makeKit({ page, evidenceDir, dryRun: true, log }), log }); }
}
