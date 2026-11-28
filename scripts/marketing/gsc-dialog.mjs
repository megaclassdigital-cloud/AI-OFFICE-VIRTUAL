// gsc-dialog.mjs — menutup dialog Search Console (hasil "Indexing requested", kuota, peringatan) sampai benar-benar hilang.
// Bug 21 Nov 2026: tombol penutup dicari dengan pola longgar sekali klik tanpa verifikasi, sehingga dialog tertinggal terbuka dan owner harus menutup manual.
export const CLOSE_RE = /^\s*(got it|mengerti|tutup|close|oke|ok|selesai|done|dismiss|lanjutkan|continue)\s*$/i;
// Menu samping Search Console juga ber-role="dialog" (aria-label "navigational drawer"). Bila dianggap dialog, tombol terakhirnya
// ("Tentang Search Console") ikut diklik dan membuka panel Bantuan yang menutupi tombol indexing (akar galat timeout 26-27 Nov 2026).
export const DIALOG = ['[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]'].map((s) => s + ':not([aria-label*="drawer" i])').join(', ');

const visibleDialogs = (page) => page.locator(DIALOG).filter({ visible: true });

/**
 * Panel "Bantuan" Search Console (iframe help_panel_main_frame) bukan dialog, tetapi menutupi tombol "Minta pengindeksan" sehingga setiap klik
 * kehabisan waktu (terbukti 27 Nov 2026). Disembunyikan dari halaman: naik dari iframe selama pembungkusnya tidak memuat isi aplikasi.
 */
export async function hideHelpPanel(page) {
  try {
    await page.evaluate(() => {
      let el = document.querySelector('#help_panel_main_frame'); if (!el) return;
      while (el.parentElement && el.parentElement !== document.body && !el.parentElement.querySelector('c-wiz, [role="search"], [role="main"]')) el = el.parentElement;
      el.style.display = 'none';
    });
  } catch { /* halaman sedang berpindah: tidak ada yang perlu disembunyikan */ }
}

/**
 * Tutup semua dialog yang terlihat. Urutan upaya per putaran: (1) tombol bernama penutup di DALAM dialog, atau tombol berlabel Close/Tutup;
 * (2) tombol Escape; (3) tombol terakhir di dialog (pada dialog informasi, itu tombol penutup). Mengembalikan true bila tidak ada dialog tersisa.
 */
export async function closeDialogs(page, { tries = 5, waitMs = 1200 } = {}) {
  for (let i = 0; i < tries; i++) {
    await hideHelpPanel(page); // panel ini bisa terbuka lagi sendiri dan ikut terhitung sebagai dialog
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
  await hideHelpPanel(page);
  return (await visibleDialogs(page).count()) === 0;
}
