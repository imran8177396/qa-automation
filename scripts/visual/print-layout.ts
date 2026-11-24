/**
 * Print layout check: with print media emulated, the page must not overflow sideways, must keep its text, and must
 * not leave a large fixed or sticky element covering the sheet. Pure verdict plus the in-page sampler; the spec only
 * opens the page. Emulated print media is not a paginated print preview: page breaks and paper size are not judged.
 */

export interface PrintSample {
  scrollWidth: number;
  clientWidth: number;
  /** Length of the visible text (innerText), so hidden content shows up as a drop. */
  textLength: number;
  /** Elements reaching past the right edge, as "tag#id right=N". */
  overflowing: string[];
  /** Fixed or sticky elements, as "tag#id N% of the viewport". */
  fixedCoverage: Array<{ name: string; percent: number }>;
}

export interface PrintVerdict {
  status: 'PASS' | 'FAIL' | 'NOT_TESTED';
  detail: string;
  problems: string[];
}

/** Below this much screen text there is nothing meaningful to compare against (an unrendered page). */
export const MIN_SCREEN_TEXT = 200;
/** Print text under this share of the screen text means content is hidden in print. */
export const MIN_PRINT_TEXT_SHARE = 0.5;
/** A fixed or sticky element covering more than this share of the viewport repeats over every printed sheet. */
export const MAX_FIXED_COVERAGE_PERCENT = 25;

export function judgePrintLayout(screen: PrintSample, print: PrintSample): PrintVerdict {
  if (screen.textLength < MIN_SCREEN_TEXT) {
    return {
      status: 'NOT_TESTED',
      detail: `Only ${screen.textLength} characters of text were visible on screen (need ${MIN_SCREEN_TEXT}); the page may not have rendered, so print was not judged.`,
      problems: [],
    };
  }
  const problems: string[] = [];
  if (print.scrollWidth > print.clientWidth + 1) {
    const listed = print.overflowing.slice(0, 5).join('; ') || 'none listed';
    problems.push(`print layout is ${print.scrollWidth}px wide in a ${print.clientWidth}px viewport (wider: ${listed})`);
  }
  if (print.textLength < screen.textLength * MIN_PRINT_TEXT_SHARE) {
    problems.push(`only ${print.textLength} of ${screen.textLength} text characters stay visible in print (content is hidden)`);
  }
  for (const row of print.fixedCoverage.filter((item) => item.percent > MAX_FIXED_COVERAGE_PERCENT).slice(0, 5)) {
    problems.push(`${row.name} stays fixed over ${row.percent}% of the sheet`);
  }
  if (problems.length > 0) return { status: 'FAIL', detail: problems.join('. '), problems };
  return {
    status: 'PASS',
    detail: `Print layout fits ${print.clientWidth}px, keeps ${print.textLength} of ${screen.textLength} text characters and has no large fixed overlay.`,
    problems: [],
  };
}

/** In-page sampler (a string, so no compiler helpers are injected). Returns a PrintSample. */
export const COLLECT_PRINT_SAMPLE = `(() => {
  const root = document.documentElement;
  const clientWidth = root.clientWidth;
  const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '');
  const overflowing = [];
  const fixedCoverage = [];
  const viewportArea = Math.max(1, clientWidth * window.innerHeight);
  for (const el of document.body.querySelectorAll('*')) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    if (box.right > clientWidth + 1 && overflowing.length < 5) overflowing.push(name(el) + ' right=' + Math.round(box.right));
    if (style.position === 'fixed' || style.position === 'sticky') {
      const w = Math.max(0, Math.min(box.right, clientWidth) - Math.max(box.left, 0));
      const h = Math.max(0, Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0));
      const percent = Math.round((w * h * 100) / viewportArea);
      if (percent > 0) fixedCoverage.push({ name: name(el), percent });
    }
  }
  return {
    scrollWidth: root.scrollWidth,
    clientWidth,
    textLength: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().length,
    overflowing,
    fixedCoverage,
  };
})()`;
