import { chromium } from 'playwright';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import fs from 'node:fs/promises';

const URL_OU_FICHIER = process.env.MAGAZINE_URL
  ? process.env.MAGAZINE_URL
  : `file://${path.resolve('index.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });

await page.goto(URL_OU_FICHIER, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

// Essaie de détecter combien de pages/slides existent dans la visionneuse
const totalPages = await page.evaluate(() => {
  const txt = document.body.innerText || '';
  const match = txt.match(/(\d+)\s*\/\s*(\d+)/);
  return match ? Number(match[2]) : 1;
});

const mergedPdf = await PDFDocument.create();

for (let i = 0; i < totalPages; i++) {
  await page.emulateMedia({ media: 'print' });
  const pdfBytes = await page.pdf({
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }
  });

  const srcPdf = await PDFDocument.load(pdfBytes);
  const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
  copiedPages.forEach((p) => mergedPdf.addPage(p));

  if (i < totalPages - 1) {
    // Clique sur la flèche "suivante" si présente, sinon flèche droite clavier
    const nextBtn = page.locator('button[aria-label*="next" i], button:has-text("›"), button:has-text(">")').first();
    if (await nextBtn.count()) {
      await nextBtn.click();
    } else {
      await page.keyboard.press('ArrowRight');
    }
    await page.waitForTimeout(700);
  }
}

await fs.writeFile('magazine.pdf', await mergedPdf.save());
await browser.close();
console.log(`PDF généré : magazine.pdf (${totalPages} page(s))`);
