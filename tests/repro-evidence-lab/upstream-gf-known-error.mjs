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
  'script_url',
  'asset_version',
  'local_asset_sha256',
  'browser_response_sha256',
  'line',
  'column',
  'document',
  'scenario',
  'occurrence',
]);

const ALLOWED_OBSERVATION_KEYS = new Set([
  'url',
  'pathname',
  'asset_version',
  'status',
  'byte_length',
  'sha256',
]);

const CANONICAL_ENTRY_DOCUMENT_RE = /^\/[^\s?#]*\?view=entry&id=[1-9]\d*&lid=[1-9]\d*$/;
const recordAttribution = new WeakMap();

function parseCanonicalHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') return null;
  if (parsed.href !== raw) return null;
  return parsed;
}

export function parseCanonicalOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || rawOrigin.length === 0) return null;
  let parsed;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') return null;
  if (parsed.pathname !== '/' || parsed.search !== '') return null;
  if (parsed.origin !== rawOrigin) return null;
  return parsed.origin;
}

export function extractCanonicalHttpOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') return null;
  return parsed.origin;
}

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
  expectedOrigin = undefined,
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
  const hasScriptUrl = Object.hasOwn(record, 'script_url');
  if ((requireContentHashes || expectedOrigin !== undefined) && !hasScriptUrl) {
    return false;
  }
  if (hasScriptUrl) {
    const parsedScriptUrl = parseCanonicalHttpUrl(record.script_url);
    if (!parsedScriptUrl) return false;
    if (parsedScriptUrl.pathname !== ASSET) return false;
    if (parsedScriptUrl.searchParams.get('ver') !== record.asset_version) return false;
  }
  if (expectedOrigin !== undefined) {
    const canonicalOrigin = parseCanonicalOrigin(expectedOrigin);
    if (!canonicalOrigin) return false;
    if (new URL(record.script_url).origin !== canonicalOrigin) return false;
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

/**
 * Validates that an HTTP response observation recorded in
 * `upstream_asset_responses` has closed keys and a canonical HTTP(S) `url`
 * whose pathname and `?ver=` query parameter agree with `pathname` and
 * `asset_version`.
 */
export function isValidUpstreamHttpObservation(obs) {
  if (!isPlainObject(obs)) return false;
  const keys = Object.keys(obs);
  if (keys.length !== ALLOWED_OBSERVATION_KEYS.size) return false;
  for (const key of ALLOWED_OBSERVATION_KEYS) {
    if (!Object.hasOwn(obs, key)) return false;
  }
  const parsedUrl = parseCanonicalHttpUrl(obs.url);
  if (!parsedUrl) return false;
  if (obs.pathname !== ASSET || parsedUrl.pathname !== obs.pathname) return false;
  if (obs.asset_version !== null &&
      (typeof obs.asset_version !== 'string' || obs.asset_version.trim().length === 0)) {
    return false;
  }
  if (parsedUrl.searchParams.get('ver') !== obs.asset_version) return false;
  if (!Number.isInteger(obs.status) || obs.status < 100 || obs.status > 599) return false;
  if (obs.status === 200 || obs.status === 304) {
    if (!Number.isInteger(obs.byte_length) || obs.byte_length < 0) return false;
    if (!isSha256Hex(obs.sha256)) return false;
  } else {
    if (obs.byte_length !== null && (!Number.isInteger(obs.byte_length) || obs.byte_length < 0)) {
      return false;
    }
    if (obs.sha256 !== null && !isSha256Hex(obs.sha256)) return false;
  }
  return true;
}

/**
 * Verifies that an upstream GF known-error record carries matching local and
 * browser SHA-256 digests, a canonical `script_url` (matching `expectedOrigin`
 * when supplied), AND an unambiguous HTTP 200/304 witness for the exact same
 * full URL in the observed HTTP response list.
 */
export function hasUnambiguousUpstreamHttpResponseWitness(record, assetResponses, {
  expectedOrigin = undefined,
} = {}) {
  if (!isValidUpstreamGfErrorRecord(record, { requireContentHashes: true, expectedOrigin })) return false;
  if (!Array.isArray(assetResponses)) return false;
  if (!assetResponses.every(obs => isValidUpstreamHttpObservation(obs))) return false;
  const matchingResponses = assetResponses.filter(obs => obs.url === record.script_url);
  if (matchingResponses.length === 0) return false;
  return matchingResponses.every(
    obs => (obs.status === 200 || obs.status === 304) &&
      obs.pathname === record.asset &&
      obs.asset_version === record.asset_version &&
      obs.sha256 === record.browser_response_sha256
  );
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
    const tracker = options?.tracker ?? null;
    let resolvedBrowserSha256 = null;
    if (browserResponseSha256 !== null) {
      if (!isSha256Hex(browserResponseSha256) || browserResponseSha256 !== localSha256) {
        return null;
      }
      resolvedBrowserSha256 = browserResponseSha256;
    } else if (tracker !== null && typeof tracker.inspectUrl === 'function') {
      const verdict = tracker.inspectUrl(frame.url.href, localSha256);
      if (verdict.status === 'VERIFIED') {
        resolvedBrowserSha256 = verdict.sha256;
      } else if (verdict.status !== 'PENDING_OR_MISSING') {
        return null;
      }
    }

    const record = {
      ...(options?.scenario !== undefined ? { scenario: options.scenario } : {}),
      ...(options?.occurrence !== undefined ? { occurrence: options.occurrence } : {}),
      code: UPSTREAM_GF_KNOWN_ERROR,
      message: error.message,
      asset: ASSET,
      script_url: frame.url.href,
      asset_version: frame.url.searchParams.get('ver'),
      local_asset_sha256: localSha256,
      ...(resolvedBrowserSha256 !== null ? { browser_response_sha256: resolvedBrowserSha256 } : {}),
      line: frame.line,
      column: frame.column,
      document: `${document.pathname}?view=entry&id=${query.get('id')}&lid=${query.get('lid')}`,
    };
    if (!isValidUpstreamGfErrorRecord(record)) return null;
    recordAttribution.set(record, {
      frameUrl: frame.url.href,
      assetVersion: frame.url.searchParams.get('ver'),
      tracker,
    });
    return record;
  } catch {
    return null; // Anything unprovable stays fatal.
  }
}

/**
 * Tracks actual HTTP response body SHA-256 digests delivered to the browser per
 * exact script URL so evidence binds each exception frame URL (?ver=...) to its
 * actual HTTP response bytes rather than pathname-wide latest response state.
 */
export function attachUpstreamAssetResponseTracker(page, assetPath = ASSET) {
  const pending = [];
  const observations = [];
  const captureErrors = [];
  const unattributedCaptureErrors = [];
  const byUrl = new Map();

  function ensureUrlEntry(parsed) {
    let entry = byUrl.get(parsed.href);
    if (!entry) {
      entry = {
        url: parsed.href,
        pathname: parsed.pathname,
        asset_version: parsed.searchParams.get('ver'),
        hashes: new Set(),
        badStatuses: [],
        captureErrors: [],
        observations: [],
      };
      byUrl.set(parsed.href, entry);
    }
    return entry;
  }

  function inspectUrl(scriptUrl, localSha256) {
    if (unattributedCaptureErrors.length > 0) {
      return {
        status: 'CAPTURE_ERROR',
        reason: 'RESPONSE_BODY_CAPTURE_FAILED',
        script_url: scriptUrl,
        errors: [...unattributedCaptureErrors],
        local_asset_sha256: localSha256 ?? null,
      };
    }
    const entry = byUrl.get(scriptUrl);
    if (!entry) {
      return {
        status: 'PENDING_OR_MISSING',
        reason: 'NO_MATCHING_SCRIPT_HTTP_RESPONSE',
        script_url: scriptUrl,
        local_asset_sha256: localSha256 ?? null,
      };
    }
    if (entry.badStatuses.length > 0) {
      return {
        status: 'BAD_STATUS',
        reason: 'NON_OK_SCRIPT_HTTP_STATUS',
        script_url: scriptUrl,
        statuses: [...entry.badStatuses],
        errors: [...entry.captureErrors],
        local_asset_sha256: localSha256 ?? null,
      };
    }
    if (entry.captureErrors.length > 0) {
      return {
        status: 'CAPTURE_ERROR',
        reason: 'RESPONSE_BODY_CAPTURE_FAILED',
        script_url: scriptUrl,
        errors: [...entry.captureErrors],
        local_asset_sha256: localSha256 ?? null,
      };
    }
    if (entry.observations.length === 0 || entry.hashes.size === 0) {
      return {
        status: 'PENDING_OR_MISSING',
        reason: 'NO_MATCHING_SCRIPT_HTTP_RESPONSE',
        script_url: scriptUrl,
        local_asset_sha256: localSha256 ?? null,
      };
    }
    if (entry.hashes.size > 1) {
      return {
        status: 'AMBIGUOUS_URL_HASHES',
        reason: 'MULTIPLE_DIVERGENT_RESPONSES_FOR_SAME_SCRIPT_URL',
        script_url: scriptUrl,
        observed_sha256_set: [...entry.hashes],
        local_asset_sha256: localSha256 ?? null,
      };
    }
    const [sha] = entry.hashes;
    if (isSha256Hex(localSha256) && sha !== localSha256) {
      return {
        status: 'MISMATCH',
        reason: 'BROWSER_RESPONSE_SHA256_MISMATCH',
        script_url: scriptUrl,
        browser_response_sha256: sha,
        local_asset_sha256: localSha256,
      };
    }
    return {
      status: 'VERIFIED',
      script_url: scriptUrl,
      sha256: sha,
    };
  }

  if (page && typeof page.on === 'function') {
    page.on('response', response => {
      const rawUrl = typeof response?.url === 'function' ? response.url() : String(response?.url || '');
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch (error) {
        if (String(rawUrl).includes(assetPath)) {
          const msg = `Malformed script response URL (${rawUrl}): ${String(error?.message || error)}`;
          unattributedCaptureErrors.push(msg);
          captureErrors.push(msg);
        }
        return;
      }
      if (parsed.pathname !== assetPath) return;
      const entry = ensureUrlEntry(parsed);
      const task = Promise.resolve()
        .then(async () => {
          const status = typeof response.status === 'function' ? response.status() : null;
          if (status !== null && status !== 200 && status !== 304) {
            const msg = `Unexpected HTTP status ${status} for ${parsed.href}`;
            entry.badStatuses.push(status);
            entry.captureErrors.push(msg);
            captureErrors.push(msg);
            observations.push({
              url: parsed.href,
              pathname: parsed.pathname,
              asset_version: parsed.searchParams.get('ver'),
              status,
              byte_length: null,
              sha256: null,
            });
            return;
          }
          const body = await response.body();
          if (body === null || body === undefined) {
            throw new Error(`Missing HTTP response body for ${parsed.href}`);
          }
          const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
          const sha = sha256Hex(bytes);
          const obs = {
            url: parsed.href,
            pathname: parsed.pathname,
            asset_version: parsed.searchParams.get('ver'),
            status,
            byte_length: bytes.length,
            sha256: sha,
          };
          entry.hashes.add(sha);
          entry.observations.push(obs);
          observations.push(obs);
        })
        .catch(error => {
          const msg = `${parsed.href}: ${String(error?.message || error)}`;
          entry.captureErrors.push(msg);
          captureErrors.push(msg);
        });
      pending.push(task);
    });
  }

  const tracker = {
    inspectUrl,
    observations: () => [...observations],
    async flush(recordsToReconcile = []) {
      if (pending.length > 0) await Promise.allSettled(pending);
      const parityMismatches = [];
      const verifiedRecords = [];
      const rejectedRecords = [];
      if (Array.isArray(recordsToReconcile)) {
        for (const record of recordsToReconcile) {
          if (!isPlainObject(record) || record.asset !== assetPath) continue;
          const attr = recordAttribution.get(record) ?? null;
          if (attr?.tracker && attr.tracker !== tracker) continue;

          let verdict;
          if (attr?.frameUrl && Object.hasOwn(record, 'script_url') && record.script_url !== attr.frameUrl) {
            verdict = {
              status: 'INVALID_RECORD',
              reason: 'SCRIPT_URL_ATTRIBUTION_MISMATCH',
              script_url: String(record.script_url),
            };
          } else if (attr?.frameUrl || typeof record.script_url === 'string') {
            const targetUrl = attr?.frameUrl ?? record.script_url;
            verdict = inspectUrl(targetUrl, record.local_asset_sha256);
            if (verdict.status === 'PENDING_OR_MISSING') {
              verdict = { ...verdict, status: 'MISSING_RESPONSE' };
            }
          } else {
            const matches = [...byUrl.values()].filter(
              entry => entry.pathname === assetPath && entry.asset_version === (record.asset_version ?? null)
            );
            if (matches.length === 0) {
              verdict = {
                status: 'MISSING_RESPONSE',
                reason: 'NO_MATCHING_SCRIPT_HTTP_RESPONSE',
                script_url: null,
                asset_version: record.asset_version ?? null,
                local_asset_sha256: record.local_asset_sha256 ?? null,
              };
            } else if (matches.length > 1) {
              verdict = {
                status: 'AMBIGUOUS_URL',
                reason: 'AMBIGUOUS_SCRIPT_URLS_FOR_ASSET_VERSION',
                candidate_urls: matches.map(entry => entry.url),
                asset_version: record.asset_version ?? null,
                local_asset_sha256: record.local_asset_sha256 ?? null,
              };
            } else {
              verdict = inspectUrl(matches[0].url, record.local_asset_sha256);
              if (verdict.status === 'PENDING_OR_MISSING') {
                verdict = { ...verdict, status: 'MISSING_RESPONSE' };
              }
            }
          }

          if (verdict.status === 'VERIFIED') {
            record.browser_response_sha256 = verdict.sha256;
            if (isValidUpstreamGfErrorRecord(record, { requireContentHashes: true })) {
              verifiedRecords.push(record);
            } else {
              delete record.browser_response_sha256;
              const invalidVerdict = {
                status: 'INVALID_RECORD',
                reason: 'INVALID_RECONCILED_UPSTREAM_RECORD',
                script_url: verdict.script_url,
              };
              parityMismatches.push(invalidVerdict);
              rejectedRecords.push({ record, verdict: invalidVerdict });
            }
          } else {
            delete record.browser_response_sha256;
            parityMismatches.push(verdict);
            rejectedRecords.push({ record, verdict });
          }
        }
      }
      return {
        observations: [...observations],
        captureErrors: [...captureErrors],
        parityMismatches,
        verifiedRecords,
        rejectedRecords,
      };
    },
  };
  return tracker;
}

/** Collects page errors: `fatal` keeps the caller's own format, `known` is evidence. */
export function createPageErrorObserver(label, format = String) {
  const trackers = [];
  const observer = {
    fatal: [],
    known: [],
    observations() {
      return trackers.flatMap(tracker => tracker.observations());
    },
    attach(page) {
      const tracker = attachUpstreamAssetResponseTracker(page);
      trackers.push(tracker);
      page.on('pageerror', error => {
        const record = classifyUpstreamGfError(error, page.url(), process.env.WU21_WP_PATH, {
          tracker,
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
      const rejectedMap = new Map();
      for (const tracker of trackers) {
        const res = await tracker.flush(observer.known);
        results.push(res);
        for (const item of res.rejectedRecords) {
          rejectedMap.set(item.record, item.verdict);
        }
      }
      const surviving = [];
      for (const record of observer.known) {
        const failureVerdict = rejectedMap.get(record) ?? null;
        const verified =
          failureVerdict === null &&
          isValidUpstreamGfErrorRecord(record, { requireContentHashes: true });
        if (!verified) {
          delete record.browser_response_sha256;
          const reason = failureVerdict
            ? `${failureVerdict.reason}${failureVerdict.script_url ? ` (${failureVerdict.script_url})` : ''}`
            : `MISSING_VERIFIED_SCRIPT_HTTP_RESPONSE (${record.asset})`;
          observer.fatal.push(
            `Upstream GF known-error HTTP response attribution failed: ${reason}`
          );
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
      const unverified = observer.known.filter(
        record => !isValidUpstreamGfErrorRecord(record, { requireContentHashes: true })
      );
      assert.deepEqual(
        unverified,
        [],
        message ?? 'Upstream GF known-error records lack flushed and verified HTTP response SHA-256 attribution.'
      );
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
