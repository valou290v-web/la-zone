import { chromium } from 'playwright';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import fs from 'node:fs/promises';

const URL_OU_FICHIER = process.env.MAGAZINE_URL
  ? process.env.MAGAZINE_URL
  : `file://${path.resolve('index.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });

await page.goto(URL_OU_FICHIER, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// Cache le header, la barre du bas et l'aide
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
const seenImages = new Set();
let unchangedSteps = 0;

async function addPngAsPage(pngBuffer) {
  const hash = crypto.createHash('sha1').update(pngBuffer).digest('hex');
  if (seenImages.has(hash)) return false;
  seenImages.add(hash);

  const pdfTemp = await PDFDocument.create();
  const img = await pdfTemp.embedPng(pngBuffer);
  const pdfPage = pdfTemp.addPage([img.width, img.height]);
  pdfPage.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });

  const bytes = await pdfTemp.save();
  const src = await PDFDocument.load(bytes);
  const copied = await mergedPdf.copyPages(src, src.getPageIndices());
  copied.forEach((p) => mergedPdf.addPage(p));
  return true;
}

for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(500);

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

  const meta = await sharp(pngBuffer).metadata();
  const width = meta.width || 0;
  const height = meta.height || 0;
  const isSpread = width > 0 && height > 0 && width / height > 1.15;

  let addedAny = false;

  if (isSpread) {
    const halfW = Math.floor(width / 2);
    const leftPng = await sharp(pngBuffer)
      .extract({ left: 0, top: 0, width: halfW, height })
      .png()
      .toBuffer();
    const rightPng = await sharp(pngBuffer)
      .extract({ left: halfW, top: 0, width: width - halfW, height })
      .png()
      .toBuffer();

    const addedLeft = await addPngAsPage(leftPng);
    const addedRight = await addPngAsPage(rightPng);
    addedAny = addedLeft || addedRight;
  } else {
    addedAny = await addPngAsPage(pngBuffer);
  }

  if (!addedAny) {
    unchangedSteps++;
    if (unchangedSteps >= 2) break;
  } else {
    unchangedSteps = 0;
  }

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(350);
  if (unchangedSteps === 1) {
    await page.mouse.click(1520, 550).catch(() => {});
  }
}

await fs.writeFile('magazine.pdf', await mergedPdf.save());
await browser.close();
console.log(`PDF généré : magazine.pdf (${mergedPdf.getPageCount()} page(s) uniques)`);
