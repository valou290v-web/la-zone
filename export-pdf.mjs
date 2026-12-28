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

// Masque l'interface du lecteur et force le plein cadre
await page.addStyleTag({
  content: `
    html, body, #root, #app, main {
      margin: 0 !important;
      padding: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      background: #061333 !important;
      overflow: hidden !important;
    }
    * { box-shadow: none !important; border-radius: 0 !important; }
    button, nav, [class*="hint"], [class*="pill"], [class*="controls"], [class*="footer"], [class*="bar"] {
      display: none !important;
    }
  `
});

const mergedPdf = await PDFDocument.create();
const seen = new Set();

// 16 pages max selon ton lecteur (PAGES 2-3 / 16)
for (let i = 0; i < 20; i++) {
  await page.waitForTimeout(400);

  const sig = await page.evaluate(() => {
    const active = document.querySelector('.page.active, .spread.active, [data-active="true"]');
    return (active ? active.innerText : document.body.innerText || '').trim().slice(0, 250);
  });
  if (i > 0 && seen.has(sig)) break;
  seen.add(sig);

  // Capture en PNG haute résolution puis intègre dans le PDF (évite les coupures de lecteur)
  const pngBuffer = await page.screenshot({ fullPage: false, type: 'png' });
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
