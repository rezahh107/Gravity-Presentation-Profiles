import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Owner-authorized exception for exactly ONE upstream defect.
//
// Gravity Forms 3.3.0 runs, for every form[id^="gform_"]:
//   form.querySelector(".gform_fields").getAttribute("data-column-layout")
// The Gravity Flow Entry Detail form has a gform_{id} id but no .gform_fields,
// so the host's own script throws there.
//
// The error is never hidden: each occurrence is logged and stored in the
// evidence under this code together with distinct asset_version (?ver= query),
// local_asset_sha256 (installed disk file SHA-256), and browser_response_sha256
// (actual HTTP response body SHA-256 when observed). Every other page error
// stays fatal. A host release without the defective expression—or an HTTP
// response whose bytes differ from the installed file—never matches.
export const UPSTREAM_GF_KNOWN_ERROR = 'UPSTREAM_GF_KNOWN_ERROR_OBSERVED';
export const UPSTREAM_GF_KNOWN_MESSAGE = "Cannot read properties of null (reading 'getAttribute')";
export const UPSTREAM_GF_KNOWN_ASSET = '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js';

const MESSAGE = UPSTREAM_GF_KNOWN_MESSAGE;
const ASSET = UPSTREAM_GF_KNOWN_ASSET;
// V8 reports the position of the dot that starts the failing member access.
const BEFORE = 'querySelector(".gform_fields")';
const AFTER = '.getAttribute("data-column-layout")';
const positiveId = value => /^[1-9]\d*$/.test(value || '');
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSha256Hex = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const sha256Hex = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const ALLOWED_RECORD_KEYS = new Set([
  'code',
  'message',
  'asset',
  'asset_version',
  'local_asset_sha256',
  'browser_response_sha256',
  'line',
  'column',
  'document',
  'scenario',
  'occurrence',
]);

const CANONICAL_ENTRY_DOCUMENT_RE = /^\/[^\s?#]*\?view=entry&id=[1-9]\d*&lid=[1-9]\d*$/;

function topFrame(stack) {
  const line = String(stack || '').split('\n').find(value => /^\s*at\s/.test(value));
  const match = line?.match(/^\s*at (?:[^()]* \()?(https?:\/\/[^\s()]+):(\d+):(\d+)\)?\s*$/);
  return match ? { url: new URL(match[1]), line: Number(match[2]), column: Number(match[3]) } : null;
}

/**
 * Validates the complete schema and content-hash integrity of an upstream GF
 * known-error evidence record.
 */
export function isValidUpstreamGfErrorRecord(record, {
  allowedScenario = undefined,
  requireScenario = false,
  requireContentHashes = false,
} = {}) {
  if (!isPlainObject(record)) return false;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_RECORD_KEYS.has(key)) return false;
  }
  if (record.code !== UPSTREAM_GF_KNOWN_ERROR) return false;
  if (record.message !== MESSAGE) return false;
  if (record.asset !== ASSET) return false;
  if (!Object.hasOwn(record, 'asset_version')) return false;
  if (record.asset_version !== null &&
      (typeof record.asset_version !== 'string' || record.asset_version.trim().length === 0)) {
    return false;
  }
  if (!Number.isInteger(record.line) || record.line < 1) return false;
  if (!Number.isInteger(record.column) || record.column < 1) return false;
  if (typeof record.document !== 'string' || !CANONICAL_ENTRY_DOCUMENT_RE.test(record.document)) {
    return false;
  }
  if (requireScenario && (typeof record.scenario !== 'string' || record.scenario.length === 0)) {
    return false;
  }
  if (Object.hasOwn(record, 'scenario')) {
    if (typeof record.scenario !== 'string' || record.scenario.length === 0) return false;
    if (allowedScenario !== undefined && record.scenario !== allowedScenario) return false;
  }
  if (Object.hasOwn(record, 'occurrence')) {
    if (!Number.isInteger(record.occurrence) || record.occurrence < 1) return false;
  }
  const hasLocalHash = Object.hasOwn(record, 'local_asset_sha256');
  const hasBrowserHash = Object.hasOwn(record, 'browser_response_sha256');
  if (requireContentHashes && (!hasLocalHash || !hasBrowserHash)) return false;
  if (hasLocalHash) {
    if (!isSha256Hex(record.local_asset_sha256)) return false;
    if (record.asset_version !== null && record.local_asset_sha256 === record.asset_version) return false;
  }
  if (hasBrowserHash) {
    if (!isSha256Hex(record.browser_response_sha256)) return false;
    if (record.asset_version !== null && record.browser_response_sha256 === record.asset_version) return false;
  }
  if (hasLocalHash && hasBrowserHash && record.browser_response_sha256 !== record.local_asset_sha256) {
    return false;
  }
  return true;
}

/** Returns the evidence record for the one known defect, otherwise null. */
export function classifyUpstreamGfError(error, pageUrl, wpPath = process.env.WU21_WP_PATH, options = {}) {
  try {
    if (!wpPath || error?.name !== 'TypeError' || error.message !== MESSAGE) return null;
    const frame = topFrame(error.stack);
    const document = new URL(pageUrl);
    if (!frame || frame.url.origin !== document.origin || frame.url.pathname !== ASSET) return null;
    const query = document.searchParams;
    if (query.get('view') !== 'entry' || !positiveId(query.get('id')) || !positiveId(query.get('lid'))) return null;
    // Bind to the defective expression in the installed file, not to a version
    // or column: any other getAttribute call in the same asset is rejected.
    const rawBytes = fs.readFileSync(path.join(wpPath, ASSET));
    const localSha256 = sha256Hex(rawBytes);
    const source = rawBytes.toString('utf8').split('\n')[frame.line - 1] ?? '';
    const at = frame.column - 1;
    if (at < BEFORE.length || source.slice(at - BEFORE.length, at) !== BEFORE || !source.startsWith(AFTER, at)) return null;

    const browserResponseSha256 = options?.browserResponseSha256 ?? null;
    if (browserResponseSha256 !== null) {
      if (!isSha256Hex(browserResponseSha256) || browserResponseSha256 !== localSha256) {
        return null;
      }
    }

    const record = {
      code: UPSTREAM_GF_KNOWN_ERROR,
      message: error.message,
      asset: ASSET,
      asset_version: frame.url.searchParams.get('ver'),
      local_asset_sha256: localSha256,
      ...(browserResponseSha256 !== null ? { browser_response_sha256: browserResponseSha256 } : {}),
      line: frame.line,
      column: frame.column,
      document: `${document.pathname}?view=entry&id=${query.get('id')}&lid=${query.get('lid')}`,
    };
    return isValidUpstreamGfErrorRecord(record) ? record : null;
  } catch {
    return null; // Anything unprovable stays fatal.
  }
}

/**
 * Tracks actual HTTP response body SHA-256 digests delivered to the browser for
 * the Gravity Forms theme script so evidence distinguishes ?ver= metadata from
 * local disk SHA-256 and actual browser response SHA-256.
 */
export function attachUpstreamAssetResponseTracker(page, assetPath = ASSET) {
  const pending = [];
  const observations = [];
  const captureErrors = [];
  let latestSha256 = null;

  if (page && typeof page.on === 'function') {
    page.on('response', response => {
      let parsed;
      try {
        parsed = new URL(typeof response.url === 'function' ? response.url() : String(response?.url || ''));
      } catch {
        return;
      }
      if (parsed.pathname !== assetPath) return;
      const task = Promise.resolve()
        .then(async () => {
          const body = await response.body();
          const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body ?? '');
          const sha = sha256Hex(bytes);
          const status = typeof response.status === 'function' ? response.status() : null;
          observations.push({
            url: parsed.href,
            pathname: parsed.pathname,
            asset_version: parsed.searchParams.get('ver'),
            status,
            byte_length: bytes.length,
            sha256: sha,
          });
          latestSha256 = sha;
        })
        .catch(error => {
          captureErrors.push(String(error?.message || error));
        });
      pending.push(task);
    });
  }

  return {
    latestSha256: () => latestSha256,
    observations: () => [...observations],
    async flush(recordsToReconcile = []) {
      if (pending.length > 0) await Promise.allSettled(pending);
      const parityMismatches = [];
      if (Array.isArray(recordsToReconcile)) {
        for (const record of recordsToReconcile) {
          if (!isPlainObject(record) || record.asset !== assetPath) continue;
          if (latestSha256 !== null && !Object.hasOwn(record, 'browser_response_sha256')) {
            record.browser_response_sha256 = latestSha256;
          }
          if (captureErrors.length > 0) {
            parityMismatches.push({
              reason: 'RESPONSE_BODY_CAPTURE_FAILED',
              errors: [...captureErrors],
              local_asset_sha256: record.local_asset_sha256 ?? null,
            });
          } else if (Object.hasOwn(record, 'browser_response_sha256') &&
                     Object.hasOwn(record, 'local_asset_sha256') &&
                     record.browser_response_sha256 !== record.local_asset_sha256) {
            parityMismatches.push({
              reason: 'BROWSER_RESPONSE_SHA256_MISMATCH',
              browser_response_sha256: record.browser_response_sha256,
              local_asset_sha256: record.local_asset_sha256,
            });
          }
        }
      }
      return {
        latestSha256,
        observations: [...observations],
        captureErrors: [...captureErrors],
        parityMismatches,
      };
    },
  };
}

/** Collects page errors: `fatal` keeps the caller's own format, `known` is evidence. */
export function createPageErrorObserver(label, format = String) {
  const trackers = [];
  const observer = {
    fatal: [],
    known: [],
    attach(page) {
      const tracker = attachUpstreamAssetResponseTracker(page);
      trackers.push(tracker);
      page.on('pageerror', error => {
        const record = classifyUpstreamGfError(error, page.url(), process.env.WU21_WP_PATH, {
          browserResponseSha256: tracker.latestSha256(),
        });
        if (!record) {
          observer.fatal.push(format(error));
          return;
        }
        observer.known.push(record);
        console.log(`${UPSTREAM_GF_KNOWN_ERROR} ${JSON.stringify({ gate: label, ...record })}`);
      });
      return page;
    },
    async flush() {
      const results = [];
      for (const tracker of trackers) {
        results.push(await tracker.flush(observer.known));
      }
      const surviving = [];
      for (const record of observer.known) {
        if (Object.hasOwn(record, 'browser_response_sha256') &&
            record.browser_response_sha256 !== record.local_asset_sha256) {
          observer.fatal.push(
            `Upstream GF asset HTTP response SHA-256 (${record.browser_response_sha256}) differed from installed disk SHA-256 (${record.local_asset_sha256})`
          );
          delete record.browser_response_sha256;
        } else {
          surviving.push(record);
        }
      }
      observer.known.splice(0, observer.known.length, ...surviving);
      return results;
    },
    assertClean(message) {
      if (message === undefined) assert.deepEqual(observer.fatal, []);
      else assert.deepEqual(observer.fatal, [], message);
    },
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
    await observer.flush();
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
