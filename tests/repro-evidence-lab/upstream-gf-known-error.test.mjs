import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { after, test } from 'node:test';
import { UPSTREAM_GF_KNOWN_ERROR, classifyUpstreamGfError, createPageErrorObserver } from './upstream-gf-known-error.mjs';

const wp = fs.mkdtempSync(path.join(os.tmpdir(), 'gpp-upstream-gf-'));
after(() => fs.rmSync(wp, { recursive: true, force: true }));
const dist = '/wp-content/plugins/gravityforms/assets/js/dist/';
// Synthetic stand-in: only the defective expression matters, no vendor file is committed.
const defect = 'form.querySelector(".gform_fields").getAttribute("data-column-layout");';
const source = `${defect}form.querySelector(".other").getAttribute("data-column-layout");` +
  'form.querySelector(".gform_fields").getAttribute("id");';
fs.mkdirSync(path.join(wp, dist), { recursive: true });
for (const name of ['scripts-theme.min.js', 'utils.min.js']) fs.writeFileSync(path.join(wp, dist, name), source);

const origin = 'http://127.0.0.1:8080';
const detail = `${origin}/wp-admin/admin.php?page=gravityflow-inbox&view=entry&id=3&lid=41`;
const message = "Cannot read properties of null (reading 'getAttribute')";
const column = nth => {
  let at = -1;
  for (let i = 0; i < nth; i++) at = source.indexOf('.getAttribute', at + 1);
  return at + 1;
};
function pageError({ name = 'TypeError', text = message, asset = `${origin}${dist}scripts-theme.min.js`, at = column(1), stack } = {}) {
  const error = new Error(text);
  error.name = name;
  error.stack = stack ?? `${name}: ${text}\n    at ${asset}?ver=abc:1:${at}\n    at n (${origin}${dist}utils.min.js?ver=abc:1:9)`;
  return error;
}

test('the exact upstream defect on Flow Entry Detail is recorded under its code', () => {
  const record = classifyUpstreamGfError(pageError(), detail, wp);
  assert.equal(record?.code, UPSTREAM_GF_KNOWN_ERROR);
  assert.equal(record.document, '/wp-admin/admin.php?view=entry&id=3&lid=41');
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
};
for (const [name, [error, url = detail, root = wp]] of Object.entries(rejected)) {
  test(`negative control: ${name} stays fatal`, () => assert.equal(classifyUpstreamGfError(error, url, root), null));
}

test('an unconfigured WordPress path keeps the error fatal', () => {
  const previous = process.env.WU21_WP_PATH;
  delete process.env.WU21_WP_PATH;
  try { assert.equal(classifyUpstreamGfError(pageError(), detail), null); }
  finally { if (previous !== undefined) process.env.WU21_WP_PATH = previous; }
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
