// threads.mjs — alur unggah ke Threads web (threads.com) untuk Mega Class: teks + gambar (carousel/single) atau video MP4.
// Sama seperti instagram.mjs: dry-run dan LIVE memakai persiapan yang SAMA (prepareThreads); beda hanya di akhir (dry-run membuang draf, live menekan Post).
// Tidak berimprovisasi: tiap langkah punya pra-syarat, bila tidak cocok berhenti dengan StepError SEBELUM Post. Klik berpagar assertClickAllowed (tombol Post ditolak di dry-run).
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { assertClickAllowed } from './guards.mjs';
import { StepError } from './instagram.mjs';

export const THREADS_HOME = 'https://www.threads.com/';
const DIALOG = 'div[role=dialog]';
export const POSTED_RE = /\bposted\b/i; // toast "Posted" setelah thread terkirim
export const FAILED_RE = /(couldn.t post|could not post|something went wrong|try again|failed to post)/i;
export const MAX_THREADS_MEDIA = 10;

function makeKit({ page, evidenceDir, dryRun, log }) {
  const click = async (loc, label, { allowFinal = false, timeout = 15000 } = {}) => { assertClickAllowed(label, { dryRun, allowFinal }); log(`klik: ${label}`); await loc.first().click({ timeout }); };
  const shot = async (name) => { await page.screenshot({ path: path.join(evidenceDir, `${name}.png`) }).catch(() => {}); };
  return { click, shot };
}

/** Berkas media yang diunggah: slide PNG (maks 10) ATAU satu video; kosong = thread teks saja. */
export const mediaOf = (pkg) => (pkg.video?.path ? [pkg.video.path] : (pkg.slides ?? []).slice(0, MAX_THREADS_MEDIA).map((s) => s.path));

export async function prepareThreads({ page, pkg, evidenceDir, dryRun, log = () => {} }) {
  mkdirSync(evidenceDir, { recursive: true });
  const kit = makeKit({ page, evidenceDir, dryRun, log });
  const { click, shot } = kit;
  let step = 'awal';
  const fail = (e) => (e instanceof StepError ? e : new StepError(step, String(e.message).split('\n')[0].slice(0, 240)));
  try {
    step = 'halaman';
    if (!/threads\.(com|net)/.test(page.url())) await page.goto(THREADS_HOME, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded'); await page.waitForTimeout(3500);
    if (/\/login|accounts\/login|\/challenge/.test(page.url())) throw new StepError(step, `Threads meminta login (${page.url().replace(/\?.*/, '')}); jalankan social-login.mjs --brand megaclass --platform threads`);

    step = 'buka composer';
    // Dua jalan masuk: kolom "What's new?" di atas beranda, atau ikon "+" (Create) di sidebar. Pakai yang tampil lebih dulu.
    const entry = page.getByText(/^What.s new\?$/i).or(page.locator('svg[aria-label="Create"]')).or(page.getByRole('button', { name: /^Create$/i }));
    await entry.first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => { throw new StepError(step, 'pintu composer ("What\'s new?" / Create) tidak tampil (belum login atau antarmuka berubah)'); });
    await click(entry, 'buka composer');
    const box = page.locator(`${DIALOG} [contenteditable=true], ${DIALOG} [role=textbox]`).first();
    await box.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new StepError(step, 'kolom teks thread tidak muncul'); });

    step = 'isi teks';
    await box.click(); await page.keyboard.insertText(pkg.captionFull); await page.waitForTimeout(1200);
    const typed = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (!typed.includes(pkg.captionFull.replace(/\s+/g, ' ').slice(0, 40))) throw new StepError(step, 'teks yang terisi tidak cocok dengan paket');
    if (pkg.captionFull.length > 500) throw new StepError(step, `caption ${pkg.captionFull.length} karakter melebihi 500 (Threads)`);

    const files = mediaOf(pkg);
    if (files.length) {
      step = 'unggah media';
      const attach = page.locator(`${DIALOG} [aria-label*="Attach media" i]`).or(page.locator(DIALOG).getByRole('button', { name: /attach media/i }));
      await attach.first().waitFor({ state: 'attached', timeout: 15000 }).catch(() => { throw new StepError(step, 'ikon "Attach media" tidak ada (antarmuka berubah)'); });
      const chooserP = page.waitForEvent('filechooser', { timeout: 15000 });
      await click(attach, 'Attach media');
      await (await chooserP).setFiles(files);
      // media terpasang bila pratinjau (img/video) muncul di dialog; video butuh waktu lebih lama
      const t0 = Date.now(); let ok = false;
      while (Date.now() - t0 < (pkg.video?.path ? 180000 : 60000)) {
        const n = await page.locator(`${DIALOG} img[src^="blob:"], ${DIALOG} video, ${DIALOG} img[alt]`).count().catch(() => 0);
        const text = await page.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', DIALOG).catch(() => '');
        if (FAILED_RE.test(text)) throw new StepError(step, 'Threads menolak media: ' + (text.match(FAILED_RE)?.[0] ?? ''));
        if (n >= 1) { ok = true; break; }
        await page.waitForTimeout(2000);
      }
      if (!ok) throw new StepError(step, 'pratinjau media tidak muncul di composer');
      await page.waitForTimeout(2000);
      await shot('01-media-terpasang');
    }

    step = 'tombol Post';
    const post = page.locator(DIALOG).getByRole('button', { name: /^Post$/ });
    await post.first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new StepError(step, 'tombol "Post" tidak ada di composer'); });
    await shot('02-composer-terisi');
    return { kit, post };
  } catch (e) { await shot('galat').catch(() => {}); throw fail(e); }
}

/** Buang composer: Escape lalu "Discard" bila Threads bertanya. Dry-run tidak boleh meninggalkan draf. */
export async function discardComposer({ page, kit, log = () => {} }) {
  try {
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
    const discard = page.getByRole('button', { name: /^Discard$/i }).or(page.getByText(/^Discard$/));
    if (await discard.count()) { await kit.click(discard, 'Discard'); log('composer dibuang'); }
  } catch (e) { log(`peringatan: gagal membuang composer (${String(e.message).slice(0, 80)})`); }
}

export async function dryRunThreads({ page, pkg, evidenceDir, log = () => {} }) {
  let prep = null;
  try { prep = await prepareThreads({ page, pkg, evidenceDir, dryRun: true, log }); return { ok: true, stoppedBefore: 'Post', media: mediaOf(pkg).length, captionChars: pkg.captionFull.length, evidenceDir }; }
  finally { await discardComposer({ page, kit: prep?.kit ?? makeKit({ page, evidenceDir, dryRun: true, log }), log }); }
}

/** LIVE: persiapan yang sama, tekan Post (izin eksplisit), lalu verifikasi. Tidak pernah diulang otomatis bila hasil tidak pasti. */
export async function postThreads({ page, pkg, evidenceDir, log = () => {}, onBeforeShare = async () => {} }) {
  const prep = await prepareThreads({ page, pkg, evidenceDir, dryRun: false, log });
  await onBeforeShare();
  await prep.kit.click(prep.post, 'Post', { allowFinal: true });
  const t0 = Date.now(); let closed = false;
  while (Date.now() - t0 < 90000) {
    const text = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (FAILED_RE.test(text)) { await prep.kit.shot('03-gagal'); return { status: 'tidak_pasti', reason: 'Threads menampilkan pesan gagal setelah Post: ' + (text.match(FAILED_RE)?.[0] ?? ''), evidenceDir }; }
    closed = !(await page.locator(DIALOG).count().catch(() => 1));
    if (closed && POSTED_RE.test(text)) { await prep.kit.shot('03-terkirim'); log('Threads mengonfirmasi: thread terkirim'); return { status: 'diposting', evidenceDir }; }
    await page.waitForTimeout(2000);
  }
  await prep.kit.shot('03-hasil-tidak-pasti');
  return { status: 'tidak_pasti', reason: closed ? 'composer tertutup tetapi konfirmasi "Posted" tidak terlihat' : 'composer masih terbuka 90 detik setelah Post', evidenceDir };
}
