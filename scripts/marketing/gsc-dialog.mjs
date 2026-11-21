// gsc-dialog.mjs — menutup dialog Search Console (hasil "Indexing requested", kuota, peringatan) sampai benar-benar hilang.
// Bug 21 Nov 2026: tombol penutup dicari dengan pola longgar sekali klik tanpa verifikasi, sehingga dialog tertinggal terbuka dan owner harus menutup manual.
export const CLOSE_RE = /^\s*(got it|mengerti|tutup|close|oke|ok|selesai|done|dismiss|lanjutkan|continue)\s*$/i;
const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

const visibleDialogs = (page) => page.locator(DIALOG).filter({ visible: true });

/**
 * Tutup semua dialog yang terlihat. Urutan upaya per putaran: (1) tombol bernama penutup di DALAM dialog, atau tombol berlabel Close/Tutup;
 * (2) tombol Escape; (3) tombol terakhir di dialog (pada dialog informasi, itu tombol penutup). Mengembalikan true bila tidak ada dialog tersisa.
 */
export async function closeDialogs(page, { tries = 5, waitMs = 1200 } = {}) {
  for (let i = 0; i < tries; i++) {
    const dlg = visibleDialogs(page).last();
    if (!(await dlg.count())) return true;
    const named = dlg.getByRole('button', { name: CLOSE_RE }).or(dlg.getByText(CLOSE_RE)).or(dlg.locator('[aria-label="Close" i], [aria-label="Tutup" i]')).first();
    try {
      if (i === 0 || i === 3) { if (await named.count()) await named.click({ timeout: 4000 }); else await page.keyboard.press('Escape'); }
      else if (i === 1) await page.keyboard.press('Escape');
      else if (i === 2) await named.count() ? await named.click({ timeout: 4000, force: true }) : await dlg.getByRole('button').last().click({ timeout: 4000 });
      else await dlg.getByRole('button').last().click({ timeout: 4000, force: true });
    } catch { /* putaran berikutnya mencoba cara lain */ }
    await page.waitForTimeout(waitMs);
  }
  return (await visibleDialogs(page).count()) === 0;
}
