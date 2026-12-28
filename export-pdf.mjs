import { chromium } from 'playwright';
import path from 'node:path';

const URL_OU_FICHIER = process.env.MAGAZINE_URL
  ? process.env.MAGAZINE_URL
  : `file://${path.resolve('index.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage();

await page.goto(URL_OU_FICHIER, { waitUntil: 'networkidle' });
await page.emulateMedia({ media: 'print' });

await page.pdf({
  path: 'magazine.pdf',
  format: 'A4',
  printBackground: true,
  preferCSSPageSize: true,
  margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' }
});

await browser.close();
console.log('PDF généré : magazine.pdf');
