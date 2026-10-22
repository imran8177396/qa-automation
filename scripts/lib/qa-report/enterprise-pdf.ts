import fs from 'fs';
import path from 'path';
import { logStep } from '../logger';
import { applySafePlaywrightBrowsersPath } from '../runtime-env';

export async function writeEnterprisePdf(htmlPath: string, pdfPath: string): Promise<string> {
  applySafePlaywrightBrowsersPath(process.env);
  const { chromium } = await import('@playwright/test');
  fs.mkdirSync(path.dirname(pdfPath), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    logStep('Opening HTML for PDF');
    const page = await browser.newPage();
    const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
    await page.goto(fileUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.evaluate(() => {
      document.querySelectorAll('table').forEach((table) => {
        const rows = Array.from(table.querySelectorAll('tr'));
        if (rows.length <= 40) return;
        rows.slice(40).forEach((row) => row.remove());
        const note = document.createElement('p');
        note.textContent = 'Table truncated in the PDF after 40 rows. Full rows remain in the HTML and JSON reports.';
        table.insertAdjacentElement('afterend', note);
      });
    });
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      landscape: true,
      scale: 0.8,
      printBackground: true,
      margin: {
        top: '16mm',
        right: '12mm',
        bottom: '16mm',
        left: '12mm',
      },
      displayHeaderFooter: true,
      headerTemplate:
        '<div style="font-size:8px; width:100%; text-align:right; color:#64748b; padding-right:12mm;">QA Test Execution Report</div>',
      footerTemplate:
        '<div style="font-size:8px; width:100%; text-align:center; color:#64748b;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    await browser.close();
  }

  return pdfPath;
}
