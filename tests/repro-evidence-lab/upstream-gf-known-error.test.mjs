import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { after, test } from 'node:test';
import {
  UPSTREAM_GF_KNOWN_ASSET,
  UPSTREAM_GF_KNOWN_ERROR,
  UPSTREAM_GF_KNOWN_MESSAGE,
  attachUpstreamAssetResponseTracker,
  classifyUpstreamGfError,
  createPageErrorObserver,
  hasUnambiguousUpstreamHttpResponseWitness,
  isValidUpstreamGfErrorRecord,
  isValidUpstreamHttpObservation,
} from './upstream-gf-known-error.mjs';

const wp = fs.mkdtempSync(path.join(os.tmpdir(), 'gpp-upstream-gf-'));
after(() => fs.rmSync(wp, { recursive: true, force: true }));
const dist = '/wp-content/plugins/gravityforms/assets/js/dist/';
// Synthetic stand-in: only the defective expression matters, no vendor file is committed.
const defect = 'form.querySelector(".gform_fields").getAttribute("data-column-layout");';
const source = `${defect}form.querySelector(".other").getAttribute("data-column-layout");` +
  'form.querySelector(".gform_fields").getAttribute("id");';
const expectedSha256 = crypto.createHash('sha256').update(source).digest('hex');
fs.mkdirSync(path.join(wp, dist), { recursive: true });
for (const name of ['scripts-theme.min.js', 'utils.min.js']) fs.writeFileSync(path.join(wp, dist, name), source);

const origin = 'http://127.0.0.1:8080';
const detail = `${origin}/wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=3&lid=41`;
const message = UPSTREAM_GF_KNOWN_MESSAGE;
const column = nth => {
  let at = -1;
  for (let i = 0; i < nth; i++) at = source.indexOf('.getAttribute', at + 1);
  return at + 1;
};
function pageError({ name = 'TypeError', text = message, asset = `${origin}${dist}scripts-theme.min.js`, ver = 'aadb4fd5a52ecf204a2cc5cbd58b14b5', at = column(1), stack } = {}) {
  const error = new Error(text);
  error.name = name;
  const suffix = ver === null ? '' : `?ver=${ver}`;
  error.stack = stack ?? `${name}: ${text}\n    at ${asset}${suffix}:1:${at}\n    at n (${origin}${dist}utils.min.js${suffix}:1:9)`;
  return error;
}

test('the exact upstream defect on Flow Entry Detail records distinct asset_version and SHA-256 identity', () => {
  const record = classifyUpstreamGfError(pageError(), detail, wp, { browserResponseSha256: expectedSha256 });
  assert.equal(record?.code, UPSTREAM_GF_KNOWN_ERROR);
  assert.equal(record.document, '/wp-admin/admin.php?view=entry&id=3&lid=41');
  assert.equal(record.script_url, `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`);
  assert.equal(record.asset_version, 'aadb4fd5a52ecf204a2cc5cbd58b14b5');
  assert.equal(record.local_asset_sha256, expectedSha256);
  assert.equal(record.browser_response_sha256, expectedSha256);
  assert.notEqual(record.asset_version, record.local_asset_sha256);
  assert.equal(isValidUpstreamGfErrorRecord(record, { requireContentHashes: true, expectedOrigin: origin }), true);
  assert.equal(isValidUpstreamGfErrorRecord(record, { requireContentHashes: true, expectedOrigin: 'http://127.0.0.1:9090' }), false);
});

const rejected = {
  'another property': [pageError({ text: "Cannot read properties of null (reading 'classList')" })],
  'undefined instead of null': [pageError({ text: "Cannot read properties of undefined (reading 'getAttribute')" })],
  'a longer message': [pageError({ text: `${message} extra` })],
  'another error type': [pageError({ name: 'ReferenceError' })],
  'another getAttribute receiver in the same asset': [pageError({ at: column(2) })],
  'another attribute in the same asset': [pageError({ at: column(3) })],
  'an off-by-one position': [pageError({ at: column(1) + 1 })],
  'another Gravity Forms asset': [pageError({ asset: `${origin}${dist}utils.min.js` })],
  'the same file name in GPP': [pageError({ asset: `${origin}/wp-content/plugins/gravity-presentation-profiles/scripts-theme.min.js` })],
  'another origin': [pageError({ asset: `http://127.0.0.1:9090${dist}scripts-theme.min.js` })],
  'the asset only below the top frame': [pageError({ stack: `TypeError: ${message}\n    at gpp (${origin}/gpp.js:1:1)\n    at ${origin}${dist}scripts-theme.min.js:1:${column(1)}` })],
  'an anonymous top frame': [pageError({ stack: `TypeError: ${message}\n    at <anonymous>:1:1\n    at ${origin}${dist}scripts-theme.min.js:1:${column(1)}` })],
  'a missing stack': [pageError({ stack: '' })],
  'the Inbox page': [pageError(), `${origin}/inbox/`],
  'a detail URL without an entry': [pageError(), `${origin}/wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=3`],
  'an unreadable installed asset': [pageError(), detail, path.join(wp, 'absent')],
  'mismatched browser HTTP response SHA-256': [pageError(), detail, wp, { browserResponseSha256: '0'.repeat(64) }],
  'malformed browser HTTP response SHA-256': [pageError(), detail, wp, { browserResponseSha256: 'aadb4fd5a52ecf204a2cc5cbd58b14b5' }],
};
for (const [name, [error, url = detail, root = wp, opts = {}]] of Object.entries(rejected)) {
  test(`negative control: ${name} stays fatal`, () => assert.equal(classifyUpstreamGfError(error, url, root, opts), null));
}

test('an unconfigured WordPress path keeps the error fatal', () => {
  const previous = process.env.WU21_WP_PATH;
  delete process.env.WU21_WP_PATH;
  try { assert.equal(classifyUpstreamGfError(pageError(), detail), null); }
  finally { if (previous !== undefined) process.env.WU21_WP_PATH = previous; }
});

test('response tracker captures async HTTP response SHA-256 and promotes byte tampering to fatal on flush', async () => {
  const previous = process.env.WU21_WP_PATH;
  process.env.WU21_WP_PATH = wp;
  try {
    const cleanPage = Object.assign(new EventEmitter(), { url: () => detail });
    const cleanObserver = createPageErrorObserver('unit-clean');
    cleanObserver.attach(cleanPage);
    cleanPage.emit('pageerror', pageError());
    cleanPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    await cleanObserver.flush();
    cleanObserver.assertClean();
    assert.equal(cleanObserver.known.length, 1);
    assert.equal(cleanObserver.known[0].browser_response_sha256, expectedSha256);
    assert.equal(cleanObserver.known[0].local_asset_sha256, expectedSha256);
    assert.equal(cleanObserver.observations().length, 1);
    assert.equal(cleanObserver.observations()[0].sha256, expectedSha256);

    const tamperedPage = Object.assign(new EventEmitter(), { url: () => detail });
    const tamperedObserver = createPageErrorObserver('unit-tampered');
    tamperedObserver.attach(tamperedPage);
    tamperedPage.emit('pageerror', pageError());
    tamperedPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`,
      status: () => 200,
      body: async () => Buffer.from(source + '/* tampered */', 'utf8'),
    });
    await tamperedObserver.flush();
    assert.equal(tamperedObserver.known.length, 0);
    assert.equal(tamperedObserver.fatal.length, 1);
    assert.throws(() => tamperedObserver.assertClean(), { code: 'ERR_ASSERTION' });

    const directTrackerPage = new EventEmitter();
    const tracker = attachUpstreamAssetResponseTracker(directTrackerPage);
    const v1Url = `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=v1`;
    directTrackerPage.emit('response', {
      url: () => v1Url,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    const summary = await tracker.flush([]);
    assert.equal(summary.observations.length, 1);
    assert.equal(summary.observations[0].sha256, expectedSha256);
    assert.deepEqual(tracker.inspectUrl(v1Url, expectedSha256), {
      status: 'VERIFIED',
      script_url: v1Url,
      sha256: expectedSha256,
    });
  } finally {
    if (previous === undefined) delete process.env.WU21_WP_PATH; else process.env.WU21_WP_PATH = previous;
  }
});

test('fail-closed HTTP attribution: response.body() failure, missing HTTP response, non-OK HTTP status, and unflushed assertClean all become fatal', async () => {
  const previous = process.env.WU21_WP_PATH;
  process.env.WU21_WP_PATH = wp;
  try {
    // 1a: response.body() rejection must promote the tentative known error to fatal on flush().
    const bodyFailPage = Object.assign(new EventEmitter(), { url: () => detail });
    const bodyFailObserver = createPageErrorObserver('unit-body-fail');
    bodyFailObserver.attach(bodyFailPage);
    bodyFailPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`,
      status: () => 200,
      body: async () => { throw new Error('Protocol error: No data found for resource'); },
    });
    bodyFailPage.emit('pageerror', pageError());
    const bodyFailFlush = await bodyFailObserver.flush();
    assert.equal(bodyFailObserver.known.length, 0);
    assert.equal(bodyFailObserver.fatal.length, 1);
    assert.match(bodyFailObserver.fatal[0], /RESPONSE_BODY_CAPTURE_FAILED/);
    assert.equal(bodyFailFlush[0].parityMismatches[0]?.reason, 'RESPONSE_BODY_CAPTURE_FAILED');
    assert.throws(() => bodyFailObserver.assertClean(), { code: 'ERR_ASSERTION' });

    // Missing HTTP response for the throwing script URL must promote to fatal on flush().
    const noRespPage = Object.assign(new EventEmitter(), { url: () => detail });
    const noRespObserver = createPageErrorObserver('unit-no-response');
    noRespObserver.attach(noRespPage);
    noRespPage.emit('pageerror', pageError());
    // Even before flush(), assertClean() refuses an unverified/unflushed known error.
    assert.throws(() => noRespObserver.assertClean(), { code: 'ERR_ASSERTION' });
    await noRespObserver.flush();
    assert.equal(noRespObserver.known.length, 0);
    assert.equal(noRespObserver.fatal.length, 1);
    assert.match(noRespObserver.fatal[0], /NO_MATCHING_SCRIPT_HTTP_RESPONSE/);
    assert.throws(() => noRespObserver.assertClean(), { code: 'ERR_ASSERTION' });

    // Non-OK HTTP status (e.g. 500) must promote to fatal on flush().
    const statusFailPage = Object.assign(new EventEmitter(), { url: () => detail });
    const statusFailObserver = createPageErrorObserver('unit-bad-status');
    statusFailObserver.attach(statusFailPage);
    statusFailPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`,
      status: () => 500,
      body: async () => Buffer.from(source, 'utf8'),
    });
    statusFailPage.emit('pageerror', pageError());
    await statusFailObserver.flush();
    assert.equal(statusFailObserver.known.length, 0);
    assert.equal(statusFailObserver.fatal.length, 1);
    assert.match(statusFailObserver.fatal[0], /NON_OK_SCRIPT_HTTP_STATUS/);
    assert.throws(() => statusFailObserver.assertClean(), { code: 'ERR_ASSERTION' });
  } finally {
    if (previous === undefined) delete process.env.WU21_WP_PATH; else process.env.WU21_WP_PATH = previous;
  }
});

test('fail-closed per-URL binding: clean ?ver=new response never masks tampered ?ver=old exception, while clean ?ver=new exception passes accurately', async () => {
  const previous = process.env.WU21_WP_PATH;
  process.env.WU21_WP_PATH = wp;
  try {
    // 1b negative: ?ver=old has tampered bytes and throws; later ?ver=new has clean bytes. Must stay fatal!
    const maskedPage = Object.assign(new EventEmitter(), { url: () => detail });
    const maskedObserver = createPageErrorObserver('unit-ver-old-tampered');
    maskedObserver.attach(maskedPage);
    maskedPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=old`,
      status: () => 200,
      body: async () => Buffer.from(source + '/* tampered old */', 'utf8'),
    });
    maskedPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=new`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    maskedPage.emit('pageerror', pageError({ ver: 'old' }));
    await maskedObserver.flush();
    assert.equal(maskedObserver.known.length, 0);
    assert.equal(maskedObserver.fatal.length, 1);
    assert.throws(() => maskedObserver.assertClean(), { code: 'ERR_ASSERTION' });

    // Same-URL divergent responses: exact same ?ver=same returns tampered once and clean once -> fatal!
    const divergentSameUrlPage = Object.assign(new EventEmitter(), { url: () => detail });
    const divergentObserver = createPageErrorObserver('unit-same-url-divergent');
    divergentObserver.attach(divergentSameUrlPage);
    divergentSameUrlPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=same`,
      status: () => 200,
      body: async () => Buffer.from(source + '/* tampered */', 'utf8'),
    });
    divergentSameUrlPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=same`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    divergentSameUrlPage.emit('pageerror', pageError({ ver: 'same' }));
    await divergentObserver.flush();
    assert.equal(divergentObserver.known.length, 0);
    assert.equal(divergentObserver.fatal.length, 1);
    assert.throws(() => divergentObserver.assertClean(), { code: 'ERR_ASSERTION' });

    // Positive multi-version attribution: ?ver=old (tampered, did NOT throw) + ?ver=new (clean, threw) -> ?ver=new verified!
    const cleanNewPage = Object.assign(new EventEmitter(), { url: () => detail });
    const cleanNewObserver = createPageErrorObserver('unit-ver-new-clean');
    cleanNewObserver.attach(cleanNewPage);
    cleanNewPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=old`,
      status: () => 200,
      body: async () => Buffer.from(source + '/* tampered old */', 'utf8'),
    });
    cleanNewPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=new`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    cleanNewPage.emit('pageerror', pageError({ ver: 'new' }));
    await cleanNewObserver.flush();
    cleanNewObserver.assertClean();
    assert.equal(cleanNewObserver.known.length, 1);
    assert.equal(cleanNewObserver.known[0].asset_version, 'new');
    assert.equal(cleanNewObserver.known[0].browser_response_sha256, expectedSha256);

    // Multi-page observer attribution: page1 verified known error is not invalidated by unrelated page2 on same observer.
    const multiObserver = createPageErrorObserver('unit-multi-page');
    const page1 = multiObserver.attach(Object.assign(new EventEmitter(), { url: () => detail }));
    const page2 = multiObserver.attach(Object.assign(new EventEmitter(), { url: () => `${origin}/unrelated/` }));
    page1.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=p1`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    page1.emit('pageerror', pageError({ ver: 'p1' }));
    void page2;
    await multiObserver.flush();
    multiObserver.assertClean();
    assert.equal(multiObserver.known.length, 1);
    assert.equal(multiObserver.known[0].asset_version, 'p1');
  } finally {
    if (previous === undefined) delete process.env.WU21_WP_PATH; else process.env.WU21_WP_PATH = previous;
  }
});

test('a known error never shields another error on the same page', async () => {
  const previous = process.env.WU21_WP_PATH;
  process.env.WU21_WP_PATH = wp;
  try {
    const page = Object.assign(new EventEmitter(), { url: () => detail });
    const observer = createPageErrorObserver('unit');
    observer.attach(page);
    page.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    page.emit('pageerror', pageError());
    await observer.flush();
    observer.assertClean();
    assert.equal(observer.known.length, 1);
    page.emit('pageerror', new Error('GPP regression'));
    assert.deepEqual(observer.fatal, ['Error: GPP regression']);
    assert.throws(() => observer.assertClean(), { code: 'ERR_ASSERTION' });
  } finally {
    if (previous === undefined) delete process.env.WU21_WP_PATH; else process.env.WU21_WP_PATH = previous;
  }
});

test('isValidUpstreamGfErrorRecord enforces closed record schema and hash parity', () => {
  const validHistorical = {
    scenario: 'authorized-entry-navigation',
    code: UPSTREAM_GF_KNOWN_ERROR,
    message: UPSTREAM_GF_KNOWN_MESSAGE,
    asset: UPSTREAM_GF_KNOWN_ASSET,
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    line: 1,
    column: 66285,
    document: '/wu21-frontend-inbox/?view=entry&id=1&lid=25',
  };
  assert.equal(isValidUpstreamGfErrorRecord(validHistorical, {
    allowedScenario: 'authorized-entry-navigation',
    requireScenario: true,
  }), true);

  // hasUnambiguousUpstreamHttpResponseWitness requires content hashes, canonical script_url,
  // authoritative origin parity (when provided), and exact full-URL HTTP 200/304 witness.
  const fullScriptUrl = `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`;
  const validHashed = {
    ...validHistorical,
    script_url: fullScriptUrl,
    local_asset_sha256: expectedSha256,
    browser_response_sha256: expectedSha256,
  };
  const validObs = {
    url: fullScriptUrl,
    pathname: UPSTREAM_GF_KNOWN_ASSET,
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    status: 200,
    byte_length: source.length,
    sha256: expectedSha256,
  };
  assert.equal(isValidUpstreamHttpObservation(validObs), true);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [validObs], { expectedOrigin: origin }), true);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHistorical, [validObs]), false);
  // Missing script_url on hashed record must fail closed (F-18/R-4).
  const missingScriptUrl = { ...validHashed };
  delete missingScriptUrl.script_url;
  assert.equal(isValidUpstreamGfErrorRecord(missingScriptUrl, { requireContentHashes: true }), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(missingScriptUrl, [validObs], { expectedOrigin: origin }), false);
  // Foreign origin or extra query parameter on obs.url or script_url must fail closed (F-18/R-4).
  const foreignUrl = `https://foreign-origin.example:9443${UPSTREAM_GF_KNOWN_ASSET}?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`;
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [{ ...validObs, url: `${fullScriptUrl}&tampered=1` }], { expectedOrigin: origin }), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [{ ...validObs, url: foreignUrl }], { expectedOrigin: origin }), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(
    { ...validHashed, script_url: foreignUrl },
    [{ ...validObs, url: foreignUrl }],
    { expectedOrigin: origin }
  ), false);
  assert.equal(isValidUpstreamHttpObservation({ ...validObs, url: `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=different` }), false);
  assert.equal(isValidUpstreamHttpObservation({ ...validObs, asset_version: 'different' }), false);
  assert.equal(isValidUpstreamHttpObservation({ ...validObs, url: `${fullScriptUrl}#frag` }), false);
  assert.equal(isValidUpstreamHttpObservation({ ...validObs, extra: true }), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [{ ...validObs, asset_version: 'different' }]), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, null), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, []), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [{ ...validObs, asset_version: 'other' }]), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [{ ...validObs, status: 500 }]), false);
  assert.equal(hasUnambiguousUpstreamHttpResponseWitness(validHashed, [validObs, { ...validObs, sha256: 'f'.repeat(64) }]), false);

  for (const invalid of [
    null,
    {},
    { ...validHistorical, extra_key: true },
    { ...validHistorical, message: '' },
    { ...validHistorical, asset: '/wp-content/plugins/evil/bad.js' },
    { ...validHistorical, script_url: `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=wrong` },
    { ...validHistorical, script_url: `${origin}/wp-content/plugins/evil/bad.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5` },
    { ...validHistorical, script_url: `${fullScriptUrl}#frag` },
    (() => { const r = { ...validHistorical }; delete r.asset_version; return r; })(),
    { ...validHistorical, asset_version: '' },
    { ...validHistorical, line: 0 },
    { ...validHistorical, column: '66285' },
    { ...validHistorical, document: 'view=entry' },
    { ...validHistorical, document: '/wu21-frontend-inbox/?view=entry&id=1' },
    { ...validHistorical, local_asset_sha256: 'aadb4fd5a52ecf204a2cc5cbd58b14b5' },
    { ...validHistorical, local_asset_sha256: expectedSha256, browser_response_sha256: 'f'.repeat(64) },
    { ...validHistorical, occurrence: 0 },
  ]) {
    assert.equal(isValidUpstreamGfErrorRecord(invalid, {
      allowedScenario: 'authorized-entry-navigation',
      requireScenario: true,
    }), false);
  }
});
