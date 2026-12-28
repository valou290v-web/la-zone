import { chromium } from 'playwright';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import fs from 'node:fs/promises';

const URL_OU_FICHIER = process.env.MAGAZINE_URL
  ? process.env.MAGAZINE_URL
  : `file://${path.resolve('index.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1240, height: 1754 } });

await page.goto(URL_OU_FICHIER, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// Cache l'interface de visionneuse et supprime les bordures/ombres
await page.addStyleTag({
  content: `
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #061333 !important;
      overflow: hidden !important;
    }
    button, nav, [class*="hint"], [class*="pill"], [class*="controls"], [class*="bar"] {
      display: none !important;
    }
  `
});

// Détecte le nombre de pages via des sélecteurs courants ou un fallback clavier
const detectedCount = await page.evaluate(() => {
  const candidates = [
    document.querySelectorAll('[data-page], .page, .spread, .slide').length,
    Number(window.__TOTAL_PAGES__ || 0)
  ];
  return Math.max(1, ...candidates);
});

const maxPages = detectedCount > 1 ? detectedCount : 40;
const mergedPdf = await PDFDocument.create();
const seenHashes = new Set();

for (let i = 0; i < maxPages; i++) {
  await page.emulateMedia({ media: 'print' });
  const pdfBytes = await page.pdf({
    width: '210mm',
    height: '297mm',
    printBackground: true,
    margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }
  });

  // Évite les doublons si on arrive à la fin du magazine
  const signature = await page.evaluate(() => (document.body.innerText || '').trim().slice(0, 300));
  const key = `${i === 0 ? 'cover' : ''}-${signature}-${pdfBytes.byteLength}`;
  if (i > 0 && seenHashes.has(signature)) break;
  seenHashes.add(signature);

  const srcPdf = await PDFDocument.load(pdfBytes);
  const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
  copiedPages.forEach((p) => mergedPdf.addPage(p));

  // Essaie de passer à la page suivante
  const nextBtn = page.locator('button').last();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  if (i === 0 && seenHashes.size === 1 && (await nextBtn.count())) {
    await nextBtn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
  }
}

await fs.writeFile('magazine.pdf', await mergedPdf.save());
await browser.close();
console.log(`PDF généré : magazine.pdf (${mergedPdf.getPageCount()} page(s))`);
