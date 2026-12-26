// Synthetic bytes, key and transport only. This is not host qualification.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { accessToken, stage } from './stage-host-packages.mjs';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const rawKey = JSON.stringify({ client_email: 'ci@example.invalid', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const files = { 'drive-file-gf-1': Buffer.from('synthetic gf'), 'drive-file-flow-1': Buffer.from('synthetic flow') };
const spec = (id, version, fileId) => ({
  id, version, filename: `${id}-${version}.zip`, classification: 'PUBLISHER_DISTRIBUTION',
  size_bytes: files[fileId].length, sha256: sha(files[fileId]),
  provenance_ref: 'SYNTHETIC_TEST', rights_ref: 'SYNTHETIC_TEST', source: { kind: 'google_drive', file_id: fileId },
});

function fixture(mutate = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gpp-stage-test-'));
  for (const file of ['tests/repro-evidence-lab/verify-wu21-package-fixtures.php', 'release/compatibility.json']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.copyFileSync(file, path.join(root, file));
  }
  const manifest = { schema_version: '1.0.0', selected_packages: [
    spec('gravityforms', '3.1.1.1', 'drive-file-gf-1'), spec('gravityflow', '3.1.0', 'drive-file-flow-1'),
  ] };
  mutate(manifest.selected_packages, manifest);
  fs.mkdirSync(path.join(root, 'tests/fixtures/wu21-packages'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests/fixtures/wu21-packages/manifest.json'), JSON.stringify(manifest));
  const tempRoot = path.join(root, 'runner-temp');
  fs.mkdirSync(tempRoot);
  return { root, tempRoot, envFile: path.join(root, 'github-env') };
}

const requests = [];
const request = async (url, options) => {
  requests.push({ url, options });
  if (url.startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'synthetic-token' });
  const bytes = files[new URL(url).pathname.split('/').pop()];
  return bytes ? new Response(bytes) : new Response('no', { status: 404 });
};
const run = (f, over = {}) => stage({ ...f, ids: ['gravityforms', 'gravityflow'], rawKey, request, ...over });
const rejects = async (f, pattern, over) => {
  await assert.rejects(run(f, over), pattern);
  assert.equal(fs.existsSync(f.envFile), false, 'a failed staging must not export a package root');
  assert.deepEqual(fs.readdirSync(f.tempRoot), [], 'a failed staging must leave no package bytes');
};

test('stages exact bytes, then the shared installer selector accepts them', async () => {
  const f = fixture();
  requests.length = 0;
  const { directory } = await run(f);
  assert.equal(fs.readFileSync(f.envFile, 'utf8'), `GPP_HOST_PACKAGE_ROOT=${directory}\n`);
  assert.deepEqual(fs.readFileSync(path.join(directory, 'gravityforms-3.1.1.1.zip')), files['drive-file-gf-1']);
  assert.equal(requests[1].options.headers.Authorization, 'Bearer synthetic-token');
  const selected = spawnSync('bash', ['-c', 'source scripts/release/release-lib.sh; release_select_host_packages "$1" gravityforms,gravityflow', 'x', f.root],
    { encoding: 'utf8', env: { ...process.env, GPP_HOST_PACKAGE_ROOT: directory } });
  assert.equal(selected.status, 0, selected.stderr);
});

test('a newer version needs only a manifest change', async () => {
  const f = fixture(s => { s[1] = spec('gravityflow', '3.9.0', 'drive-file-flow-1'); });
  assert.ok(fs.existsSync(path.join((await run(f)).directory, 'gravityflow-3.9.0.zip')));
});

test('one requested package does not need the other', async () => {
  const { directory } = await run(fixture(s => { s.pop(); }), { ids: ['gravityforms'] });
  assert.deepEqual(fs.readdirSync(directory), ['gravityforms-3.1.1.1.zip']);
});

test('rejects missing, altered, oversized, quarantined and unadmitted packages', async () => {
  await rejects(fixture((s, m) => { m.selected_packages = []; }), /selected_packages is empty/);
  await rejects(fixture(s => { s.pop(); }), /Exactly one selected package/);
  await rejects(fixture(s => { s[1].source.file_id = 'drive-file-absent'; }), /HTTP 404/);
  await rejects(fixture(s => { s[1].sha256 = 'a'.repeat(64); }), /SHA-256 mismatch/);
  await rejects(fixture(s => { s[1].size_bytes -= 1; }), /exceeds its recorded size/);
  await rejects(fixture(s => { s[1].size_bytes += 1; }), /size mismatch/);
  await rejects(fixture(s => { s[1].filename = '../x.zip'; }), /identity is invalid/);
  await rejects(fixture(s => { delete s[1].source; }), /needs source/);
  await rejects(fixture(s => { delete s[1].rights_ref; }), /admission failed/);
  await rejects(fixture(s => { s[1].version = '3.0.9'; }), /compatibility minimum/);
  const quarantine = fixture();
  const verifier = path.join(quarantine.root, 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php');
  fs.writeFileSync(verifier, fs.readFileSync(verifier, 'utf8')
    .replace('ac0573b75831380417a21a455176e25eb746d718bbbd0bb70d6da6f48cba5404', sha(files['drive-file-flow-1'])));
  await rejects(quarantine, /quarantined regardless of name or source/);
});

test('credential failures are closed and never quote key material', async () => {
  await rejects(fixture(), /GPP_HOST_PACKAGES_DRIVE_KEY is unavailable/, { rawKey: '' });
  for (const bad of ['SENSITIVE', '{"client_email":"x","private_key":"SENSITIVE"}', '{"private_key":"SENSITIVE"}']) {
    await assert.rejects(accessToken(bad, request), e => /not a valid service-account/.test(e.message) && !e.message.includes('SENSITIVE'));
  }
  await rejects(fixture(), /token request failed: HTTP 401/, { request: async () => new Response('no', { status: 401 }) });
});

test('signs a read-only, short-lived assertion', async () => {
  let body;
  await accessToken(rawKey, async (url, options) => { body = options.body; return Response.json({ access_token: 't' }); }, 1000);
  const [header, claims, signature] = body.get('assertion').split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url')));
  const decoded = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.equal(decoded.scope, 'https://www.googleapis.com/auth/drive.readonly');
  assert.equal(decoded.exp - decoded.iat, 600);
});
