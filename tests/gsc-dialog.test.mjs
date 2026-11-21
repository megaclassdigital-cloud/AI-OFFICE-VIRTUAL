import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import '../scripts/playwright-env.mjs';
import { closeDialogs } from '../scripts/marketing/gsc-dialog.mjs';

// Dialog tiruan dengan struktur berbeda-beda; closeDialogs harus menutup semuanya dan melapor jujur bila tidak bisa.
const PAGES = {
  tombolBiasa: '<div role="dialog"><p>Indexing requested</p><button onclick="this.closest(\'[role=dialog]\').remove()">Got it</button></div>',
  divBertombol: '<div role="dialog"><p>Pengindeksan diminta</p><div role="button" tabindex="0" onclick="this.closest(\'[role=dialog]\').remove()"><span>Tutup</span></div></div>',
  labelClose: '<div role="dialog"><p>Hasil</p><button aria-label="Close" onclick="this.closest(\'[role=dialog]\').remove()"><svg width="10" height="10"></svg></button></div>',
  tanpaNama: '<div role="alertdialog"><p>Info</p><button onclick="this.closest(\'[role=alertdialog]\').remove()"><svg width="10" height="10"></svg></button></div>',
  hanyaEscape: '<div role="dialog" tabindex="0"><p>Kuota</p></div><script>document.addEventListener("keydown",e=>{if(e.key==="Escape")document.querySelector("[role=dialog]")?.remove()})</script>',
  bertumpuk: '<div role="dialog" id="a"><button onclick="document.getElementById(\'a\').remove()">OK</button></div><div role="dialog" id="b"><button onclick="document.getElementById(\'b\').remove()">Mengerti</button></div>',
  tanpaDialog: '<p>halaman biasa <button>Booking</button></p>',
};
let browser;
beforeAll(async () => { const { chromium } = await import('playwright'); browser = await chromium.launch({ headless: true }); }, 60000);
afterAll(async () => { await browser?.close(); });

describe('closeDialogs', () => {
  for (const [name, html] of Object.entries(PAGES)) {
    it(`menutup: ${name}`, async () => {
      const page = await browser.newPage(); await page.setContent(`<body>${html}</body>`);
      expect(await closeDialogs(page, { waitMs: 150 })).toBe(true);
      expect(await page.locator('[role="dialog"], [role="alertdialog"]').count()).toBe(0);
      await page.close();
    }, 30000);
  }
  it('tidak mengklik tombol biasa di luar dialog (mis. Booking)', async () => {
    const page = await browser.newPage(); await page.setContent('<body><button id="b" onclick="window.x=1">Booking</button></body>');
    await closeDialogs(page, { waitMs: 100 }); expect(await page.evaluate(() => window.x)).toBeUndefined(); await page.close();
  }, 30000);
  it('melapor false bila dialog tidak bisa ditutup', async () => {
    const page = await browser.newPage(); await page.setContent('<body><div role="dialog"><p>membandel</p></div></body>');
    expect(await closeDialogs(page, { tries: 2, waitMs: 100 })).toBe(false); await page.close();
  }, 30000);
});
