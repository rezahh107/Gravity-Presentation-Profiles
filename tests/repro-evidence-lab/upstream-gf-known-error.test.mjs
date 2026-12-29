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
  isValidUpstreamGfErrorRecord,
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
  assert.equal(record.asset_version, 'aadb4fd5a52ecf204a2cc5cbd58b14b5');
  assert.equal(record.local_asset_sha256, expectedSha256);
  assert.equal(record.browser_response_sha256, expectedSha256);
  assert.notEqual(record.asset_version, record.local_asset_sha256);
  assert.equal(isValidUpstreamGfErrorRecord(record, { requireContentHashes: true }), true);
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
    directTrackerPage.emit('response', {
      url: () => `${origin}${UPSTREAM_GF_KNOWN_ASSET}?ver=v1`,
      status: () => 200,
      body: async () => Buffer.from(source, 'utf8'),
    });
    const summary = await tracker.flush([]);
    assert.equal(summary.latestSha256, expectedSha256);
    assert.equal(summary.observations.length, 1);
  } finally {
    if (previous === undefined) delete process.env.WU21_WP_PATH; else process.env.WU21_WP_PATH = previous;
  }
});

test('a known error never shields another error on the same page', () => {
  const previous = process.env.WU21_WP_PATH;
  process.env.WU21_WP_PATH = wp;
  try {
    const page = Object.assign(new EventEmitter(), { url: () => detail });
    const observer = createPageErrorObserver('unit');
    observer.attach(page);
    page.emit('pageerror', pageError());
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

  for (const invalid of [
    null,
    {},
    { ...validHistorical, extra_key: true },
    { ...validHistorical, message: '' },
    { ...validHistorical, asset: '/wp-content/plugins/evil/bad.js' },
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
