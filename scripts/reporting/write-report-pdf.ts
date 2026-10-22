import fs from 'fs';
import os from 'os';
import path from 'path';
import { PATHS } from '../lib/paths';
import { logSuccess, logWarn } from '../lib/logger';
import { applySafePlaywrightBrowsersPath } from '../lib/runtime-env';
import { writeEnterprisePdf } from '../lib/qa-report/enterprise-pdf';

const LARGE_HTML_BYTES = 1_500_000;

/** Break giant single-line tables so Chromium can paginate the PDF. */
export function htmlForPdf(html: string): string {
  return html.replace(/<\/tr>/gi, '</tr>\n');
}

/** Write a PDF next to an existing HTML report. Does not replace the HTML or JSON. */
export async function writePdfBesideHtml(htmlPath: string): Promise<string | null> {
  applySafePlaywrightBrowsersPath(process.env);
  if (!fs.existsSync(htmlPath)) return null;
  const pdfPath = htmlPath.replace(/\.html$/i, '.pdf');
  if (pdfPath === htmlPath) return null;
  let source = htmlPath;
  let temp: string | null = null;
  try {
    const size = fs.statSync(htmlPath).size;
    if (size > LARGE_HTML_BYTES) {
      temp = path.join(os.tmpdir(), `qa-report-${path.basename(htmlPath, '.html')}.html`);
      fs.writeFileSync(temp, htmlForPdf(fs.readFileSync(htmlPath, 'utf8')), 'utf8');
      source = temp;
    }
    await writeEnterprisePdf(source, pdfPath);
    const summaryDir = PATHS.reports.summary;
    const summaryCopy = path.join(summaryDir, path.basename(pdfPath));
    if (path.resolve(summaryCopy) !== path.resolve(pdfPath)) {
      fs.mkdirSync(summaryDir, { recursive: true });
      fs.copyFileSync(pdfPath, summaryCopy);
    }
    logSuccess(`PDF: ${pdfPath}`);
    return pdfPath;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logWarn(`PDF was not written for ${htmlPath}: ${message}`);
    return null;
  } finally {
    if (temp && fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

if (require.main === module) {
  const html = process.argv[2];
  if (!html) {
    console.error('Usage: npx tsx scripts/reporting/write-report-pdf.ts <report.html>');
    process.exit(1);
  }
  writePdfBesideHtml(path.resolve(html))
    .then((pdf) => {
      if (!pdf) process.exit(1);
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exit(1);
    });
}
