import fs from 'fs';
import path from 'path';
import { logStep } from '../logger';
import { applySafePlaywrightBrowsersPath } from '../runtime-env';
import {
  findingsOmissionNote,
  imagesOmissionNote,
  listOmissionNote,
  PDF_MAX_IMAGES,
  PDF_MAX_LIST_ITEMS,
  planFindingsForPdf,
} from './pdf-trim';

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
    // The master report writes one card per finding, most of them BLOCKED / NOT_APPLICABLE rows. Printing all of them
    // produced a multi-thousand-page PDF, so the PDF keeps the actionable ones and says what it left out.
    const statuses = await page.evaluate(() =>
      Array.from(document.querySelectorAll('article.finding')).map((el) => el.getAttribute('data-status') ?? '')
    );
    if (statuses.length > 0) {
      const plan = planFindingsForPdf(statuses);
      if (plan.omittedTotal > 0) {
        await page.evaluate(
          ({ keep, note }) => {
            const cards = Array.from(document.querySelectorAll('article.finding'));
            const marker = document.createElement('p');
            marker.textContent = note;
            cards[0]?.insertAdjacentElement('beforebegin', marker);
            cards.forEach((card, index) => {
              if (!keep[index]) card.remove();
            });
          },
          { keep: plan.keep, note: findingsOmissionNote(plan, statuses.length) }
        );
      }
    }
    // Evidence lists (one <li> per screenshot, trace and log) run to thousands of entries; cap them like tables.
    const listSizes = await page.evaluate(() =>
      Array.from(document.querySelectorAll('ul.evidence-list')).map((list) => list.children.length)
    );
    if (listSizes.some((size) => listOmissionNote(size) !== null)) {
      await page.evaluate(
        ({ max }) => {
          document.querySelectorAll('ul.evidence-list').forEach((list) => {
            const items = Array.from(list.children);
            if (items.length <= max) return;
            items.slice(max).forEach((item) => item.remove());
            const note = document.createElement('p');
            note.textContent = `Showing ${max} of ${items.length} evidence entries in this PDF. All entries are in the HTML and JSON reports.`;
            list.insertAdjacentElement('afterend', note);
          });
        },
        { max: PDF_MAX_LIST_ITEMS }
      );
    }
    const imageCount = await page.evaluate(() => document.querySelectorAll('img').length);
    const imageNote = imagesOmissionNote(imageCount);
    if (imageNote) {
      await page.evaluate(
        ({ max, note }) => {
          Array.from(document.querySelectorAll('img'))
            .slice(max)
            .forEach((img) => (img.closest('.shot') ?? img).remove());
          const marker = document.createElement('p');
          marker.textContent = note;
          document.body.appendChild(marker);
        },
        { max: PDF_MAX_IMAGES, note: imageNote }
      );
    }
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
