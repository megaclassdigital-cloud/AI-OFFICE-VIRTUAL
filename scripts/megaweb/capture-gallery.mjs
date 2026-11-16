// Tangkap layar situs publik NYATA per industri untuk galeri referensi desain di situs Mega Class Digital.
// Bukan desain buatan AI. Tiap entri menyimpan sumber (URL) dan tanggal tangkap di manifes.
// Pakai: node scripts/megaweb/capture-gallery.mjs <folder-situs> [--only slug,slug]
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const SITE = process.argv[2];
if (!SITE) { console.error("Argumen 1: folder repo situs"); process.exit(1); }
const only = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const OUT = path.join(SITE, "public", "galeri");
const MANIFEST = path.join(SITE, "lib", "galleryData.json");

const TARGETS = [
  { slug: "stripe", industry: "Fintech", name: "Stripe", url: "https://stripe.com" },
  { slug: "linear", industry: "SaaS", name: "Linear", url: "https://linear.app" },
  { slug: "allbirds", industry: "E-commerce", name: "Allbirds", url: "https://www.allbirds.com" },
  { slug: "coursera", industry: "Edukasi", name: "Coursera", url: "https://www.coursera.org" },
  { slug: "ruangguru", industry: "Edukasi", name: "Ruangguru", url: "https://www.ruangguru.com" },
  { slug: "traveloka", industry: "Travel", name: "Traveloka", url: "https://www.traveloka.com" },
  { slug: "gojek", industry: "Logistik & Layanan", name: "Gojek", url: "https://www.gojek.com" },
  { slug: "cedars", industry: "Kesehatan", name: "Cedars-Sinai", url: "https://www.cedars-sinai.org" },
  { slug: "sweetgreen", industry: "Restoran & F&B", name: "Sweetgreen", url: "https://www.sweetgreen.com" },
  { slug: "polestar", industry: "Otomotif", name: "Polestar", url: "https://www.polestar.com/us/" },
  { slug: "bcg", industry: "Konsultan", name: "BCG", url: "https://www.bcg.com" },
  { slug: "dotproperty", industry: "Properti", name: "Dot Property", url: "https://www.dotproperty.id" },
  { slug: "charitywater", industry: "Nonprofit", name: "charity: water", url: "https://www.charitywater.org" },
  { slug: "pentagram", industry: "Agensi Kreatif", name: "Pentagram", url: "https://www.pentagram.com" },
  { slug: "theverge", industry: "Media", name: "The Verge", url: "https://www.theverge.com" },
  { slug: "peloton", industry: "Fitness", name: "Peloton", url: "https://www.onepeloton.com" },
];

const REJECT = [/^reject( all)?$/i, /^decline/i, /^deny/i, /^only necessary/i, /^necessary only/i, /^tolak/i, /^no,? thanks/i, /^refuse/i, /^essential only/i];
const CLOSE = [/^close$/i, /^dismiss/i, /^not now/i, /^no thanks/i, /^skip/i, /^tutup/i, /^later/i];

// Sembunyikan modal/banner cookie yang tersisa agar yang terlihat adalah halamannya (sama dengan menutupnya manual).
async function hideLeftovers(page) {
  await page.keyboard.press("Escape").catch(() => {});
  await page.evaluate(() => {
    const sel = '[role="dialog"],[aria-modal="true"],[id*="cookie" i],[class*="cookie" i],[id*="consent" i],[class*="consent" i],[id*="onetrust" i],[class*="modal" i],[class*="overlay" i],[class*="backdrop" i],[class*="privacy" i],[id*="intercom" i],[class*="chat-widget" i]';
    document.querySelectorAll(sel).forEach((el) => {
      const st = getComputedStyle(el);
      if (st.position === "fixed" || st.position === "sticky" || el.getAttribute("role") === "dialog" || el.getAttribute("aria-modal") === "true") el.style.setProperty("display", "none", "important");
    });
    document.documentElement.style.setProperty("overflow", "hidden", "important");
    document.body.style.setProperty("overflow", "hidden", "important");
  }).catch(() => {});
}

async function clearOverlays(page) {
  for (const set of [REJECT, CLOSE]) {
    for (const re of set) {
      const btn = page.getByRole("button", { name: re }).first();
      if (await btn.isVisible().catch(() => false)) { await btn.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(400); break; }
    }
  }
}

fs.mkdirSync(OUT, { recursive: true });
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : [];
const browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage"] });
const today = new Date().toISOString().slice(0, 10);

for (const t of TARGETS) {
  if (only.length && !only.includes(t.slug)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  try {
    const resp = await page.goto(t.url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await clearOverlays(page);
    await hideLeftovers(page);
    await page.waitForTimeout(800);
    const status = resp?.status() ?? 0;
    const title = await page.title();
    const file = path.join(OUT, `${t.slug}.jpg`);
    await page.screenshot({ path: file, type: "jpeg", quality: 72 });
    const kb = Math.round(fs.statSync(file).size / 1024);
    const entry = { ...t, image: `/galeri/${t.slug}.jpg`, capturedAt: today, httpStatus: status, pageTitle: title };
    const i = manifest.findIndex((m) => m.slug === t.slug);
    if (i >= 0) manifest[i] = entry; else manifest.push(entry);
    console.log(`OK   ${t.slug.padEnd(12)} http ${status} ${String(kb).padStart(4)} KB  "${title.slice(0, 50)}"`);
  } catch (e) {
    console.log(`FAIL ${t.slug.padEnd(12)} ${String(e.message).split("\n")[0].slice(0, 90)}`);
  } finally {
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
console.log("manifes:", manifest.length, "entri");
