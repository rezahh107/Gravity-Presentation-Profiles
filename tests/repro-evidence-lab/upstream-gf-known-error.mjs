import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Owner-authorized exception for exactly ONE upstream defect.
//
// Gravity Forms 3.3.0 runs, for every form[id^="gform_"]:
//   form.querySelector(".gform_fields").getAttribute("data-column-layout")
// The Gravity Flow Entry Detail form has a gform_{id} id but no .gform_fields,
// so the host's own script throws there. GPP neither causes nor repairs it.
//
// The error is never hidden: each occurrence is logged and stored in the
// evidence under this code. Every other page error stays fatal. A host release
// without the defective expression can never match, so nothing expires silently.
export const UPSTREAM_GF_KNOWN_ERROR = 'UPSTREAM_GF_KNOWN_ERROR_OBSERVED';

const MESSAGE = "Cannot read properties of null (reading 'getAttribute')";
const ASSET = '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js';
// V8 reports the position of the dot that starts the failing member access.
const BEFORE = 'querySelector(".gform_fields")';
const AFTER = '.getAttribute("data-column-layout")';
const positiveId = value => /^[1-9]\d*$/.test(value || '');

function topFrame(stack) {
  const line = String(stack || '').split('\n').find(value => /^\s*at\s/.test(value));
  const match = line?.match(/^\s*at (?:[^()]* \()?(https?:\/\/[^\s()]+):(\d+):(\d+)\)?\s*$/);
  return match ? { url: new URL(match[1]), line: Number(match[2]), column: Number(match[3]) } : null;
}

/** Returns the evidence record for the one known defect, otherwise null. */
export function classifyUpstreamGfError(error, pageUrl, wpPath = process.env.WU21_WP_PATH) {
  try {
    if (!wpPath || error?.name !== 'TypeError' || error.message !== MESSAGE) return null;
    const frame = topFrame(error.stack);
    const document = new URL(pageUrl);
    if (!frame || frame.url.origin !== document.origin || frame.url.pathname !== ASSET) return null;
    const query = document.searchParams;
    if (query.get('view') !== 'entry' || !positiveId(query.get('id')) || !positiveId(query.get('lid'))) return null;
    // Bind to the defective expression in the installed file, not to a version
    // or column: any other getAttribute call in the same asset is rejected.
    const source = fs.readFileSync(path.join(wpPath, ASSET), 'utf8').split('\n')[frame.line - 1] ?? '';
    const at = frame.column - 1;
    if (at < BEFORE.length || source.slice(at - BEFORE.length, at) !== BEFORE || !source.startsWith(AFTER, at)) return null;
    return {
      code: UPSTREAM_GF_KNOWN_ERROR, message: error.message, asset: ASSET,
      asset_version: frame.url.searchParams.get('ver'), line: frame.line, column: frame.column,
      document: `${document.pathname}?view=entry&id=${query.get('id')}&lid=${query.get('lid')}`,
    };
  } catch {
    return null; // Anything unprovable stays fatal.
  }
}

/** Collects page errors: `fatal` keeps the caller's own format, `known` is evidence. */
export function createPageErrorObserver(label, format = String) {
  const observer = {
    fatal: [], known: [],
    attach(page) {
      page.on('pageerror', error => {
        const record = classifyUpstreamGfError(error, page.url());
        if (!record) { observer.fatal.push(format(error)); return; }
        observer.known.push(record);
        console.log(`${UPSTREAM_GF_KNOWN_ERROR} ${JSON.stringify({ gate: label, ...record })}`);
      });
      return page;
    },
    assertClean(message) { assert.deepEqual(observer.fatal, [], message); },
  };
  return observer;
}

/**
 * Negative control on the authentic Entry Detail page. The first injected error
 * has the same type and message as the known one but another origin, the second
 * is unrelated. Both must be fatal and must make the same assertion throw.
 */
export async function provePageErrorGateStaysFatal(context, entryDetailUrl, label) {
  const observer = createPageErrorObserver(`${label}:negative-control`, error => error.message);
  const page = observer.attach(await context.newPage());
  try {
    const response = await page.goto(entryDetailUrl, { waitUntil: 'networkidle' });
    assert.equal(response?.status(), 200);
    assert.equal(new URL(page.url()).searchParams.get('view'), 'entry', 'Negative control left Entry Detail.');
    observer.assertClean('Unexpected page error before injection.');
    const known = observer.known.length;
    const unrelated = 'GPP_UNRELATED_PAGE_ERROR_CONTROL';
    await page.evaluate(marker => {
      setTimeout(() => document.querySelector('#gpp-absent-control-node').getAttribute('data-column-layout'), 0);
      setTimeout(() => { throw new Error(marker); }, 0);
    }, unrelated);
    for (let i = 0; i < 50 && observer.fatal.length < 2; i++) await page.waitForTimeout(100);
    assert.deepEqual([...observer.fatal].sort(), [MESSAGE, unrelated].sort(), 'An injected page error was not fatal.');
    assert.equal(observer.known.length, known, 'An injected page error was excused as the upstream defect.');
    assert.throws(() => observer.assertClean(), { code: 'ERR_ASSERTION' });
    console.log(`UPSTREAM_GF_KNOWN_ERROR_NEGATIVE_CONTROL_PASS ${label}`);
    return { status: 'PASS', rejected: [...observer.fatal], upstream_known_on_page: known };
  } finally {
    await page.close();
  }
}
