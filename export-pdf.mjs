import { chromium } from 'playwright';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import fs from 'node:fs/promises';

const URL_OU_FICHIER = process.env.MAGAZINE_URL
  ? process.env.MAGAZINE_URL
  : `file://${path.resolve('index.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });

await page.goto(URL_OU_FICHIER, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// Cache le header, la barre du bas et l'aide, sans toucher au fond des pages
await page.addStyleTag({
  content: `
    header, nav, footer,
    button,
    [class*="hint"], [class*="pill"], [class*="controls"], [class*="toolbar"], [class*="topbar"], [class*="bottom"] {
      display: none !important;
      visibility: hidden !important;
    }
  `
});

// Trouve le conteneur réel d'une page (ou double page) pour le rogner au pixel près
const pageSelectors = [
  '.page.active',
  '.spread.active',
  '[data-page].active',
  '.magazine-page',
  '.book-page',
  '.page',
  '.spread',
  'canvas',
  'main'
];

const mergedPdf = await PDFDocument.create();
const seen = new Set();

for (let i = 0; i < 24; i++) {
  await page.waitForTimeout(450);

  let target = null;
  for (const sel of pageSelectors) {
    const loc = page.locator(sel).first();
    if (await loc.count()) {
      const box = await loc.boundingBox().catch(() => null);
      if (box && box.width > 250 && box.height > 250) {
        target = loc;
        break;
      }
    }
  }

  const sig = await page.evaluate(() => {
    const txt = (document.body.innerText || '')
      .replace(/LA ZONE N°01.*/g, '')
      .replace(/COUVERTURE/g, '')
      .trim();
    return txt.slice(0, 220);
  });

  if (i > 0 && seen.has(sig)) break;
  seen.add(sig);

  let pngBuffer;
  try {
    if (target && (await target.isVisible().catch(() => false))) {
      await target.scrollIntoViewIfNeeded().catch(() => {});
      pngBuffer = await target.screenshot({ type: 'png', timeout: 15000 });
    } else {
      pngBuffer = await page.screenshot({ type: 'png', timeout: 15000 });
    }
  } catch {
    pngBuffer = await page.screenshot({ type: 'png', timeout: 15000 });
  }

  const pdfTemp = await PDFDocument.create();
  const img = await pdfTemp.embedPng(pngBuffer);
  const pdfPage = pdfTemp.addPage([img.width, img.height]);
  pdfPage.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });

  const bytes = await pdfTemp.save();
  const src = await PDFDocument.load(bytes);
  const copied = await mergedPdf.copyPages(src, src.getPageIndices());
  copied.forEach((p) => mergedPdf.addPage(p));

  await page.keyboard.press('ArrowRight');
}

await fs.writeFile('magazine.pdf', await mergedPdf.save());
await browser.close();
console.log(`PDF généré : magazine.pdf (${mergedPdf.getPageCount()} page(s))`);
