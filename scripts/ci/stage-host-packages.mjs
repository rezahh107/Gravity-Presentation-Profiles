// Transport only: private storage -> fresh runner directory -> GPP_HOST_PACKAGE_ROOT.
// verify-wu21-package-fixtures.php remains the single admission authority (quarantine,
// classification, rights, floors); it runs here and again at every host install.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TIMEOUT_MS = 180_000;

export function selectSources(manifest, ids) {
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error('Package IDs must be non-empty and unique.');
  const selection = manifest.selected_packages;
  if (!Array.isArray(selection) || !selection.length) {
    throw new Error('selected_packages is empty: no admitted host package is recorded, and there is no fallback.');
  }
  return ids.map(id => {
    const matches = selection.filter(p => p?.id === id);
    if (matches.length !== 1) throw new Error(`Exactly one selected package is required for ${id}.`);
    const [p] = matches;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/.test(p.filename ?? '') || !Number.isInteger(p.size_bytes) || p.size_bytes <= 0 ||
        !/^[a-f0-9]{64}$/.test(p.sha256 ?? '')) throw new Error(`Selected package identity is invalid: ${id}.`);
    if (p.source?.kind !== 'google_drive' || !/^[A-Za-z0-9_-]{10,}$/.test(p.source.file_id ?? '')) {
      throw new Error(`Selected package needs source {kind: google_drive, file_id}: ${id}.`);
    }
    return p;
  });
}

export async function accessToken(rawKey, request = fetch, now = Math.floor(Date.now() / 1000)) {
  if (!rawKey) {
    throw new Error('Secret GPP_HOST_PACKAGES_DRIVE_KEY is unavailable (not configured, or a fork pull request).');
  }
  let key;
  let assertion;
  try {
    key = JSON.parse(rawKey);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 600,
    })}`;
    if (!key.client_email) throw new Error('missing client_email');
    assertion = `${unsigned}.${crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url')}`;
  } catch {
    // Never surface parser or crypto details: they can quote key material.
    throw new Error('GPP_HOST_PACKAGES_DRIVE_KEY is not a valid service-account JSON key.');
  }
  const response = await request(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Google token request failed: HTTP ${response.status}.`);
  const token = (await response.json()).access_token;
  if (!token) throw new Error('Google token response had no access token.');
  return token;
}

export async function download(p, token, directory, request = fetch) {
  const url = `https://www.googleapis.com/drive/v3/files/${p.source.file_id}?alt=media&supportsAllDrives=true`;
  const response = await request(url, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Private download failed for ${p.id}: HTTP ${response.status}. Is the file shared with the service account?`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > p.size_bytes) throw new Error(`Downloaded package exceeds its recorded size: ${p.id}.`);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (size !== p.size_bytes) throw new Error(`Downloaded package size mismatch: ${p.id}.`);
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== p.sha256) {
    throw new Error(`Downloaded package SHA-256 mismatch: ${p.id}.`);
  }
  fs.writeFileSync(path.join(directory, p.filename), bytes, { flag: 'wx', mode: 0o600 });
}

export function admit(root, ids, directory) {
  const result = spawnSync('php', [
    path.join(root, 'tests/repro-evidence-lab/verify-wu21-package-fixtures.php'),
    path.join(root, 'tests/fixtures/wu21-packages'), `--selected-runtime=${ids.join(',')}`, directory,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Selected package admission failed: ${(result.stderr || 'verifier unavailable').trim()}`);
}

export async function stage({ root = REPO, ids, rawKey, tempRoot, envFile, request = fetch }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/wu21-packages/manifest.json'), 'utf8'));
  const packages = selectSources(manifest, ids);
  const token = await accessToken(rawKey, request);
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(tempRoot), 'gpp-host-packages-'));
  try {
    for (const p of packages) await download(p, token, directory, request);
    admit(root, ids, directory);
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  // Exported only after every requested package is complete and admitted.
  if (envFile) fs.appendFileSync(envFile, `GPP_HOST_PACKAGE_ROOT=${directory}\n`);
  return { directory, packages };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { packages } = await stage({
      ids: (process.argv[2] ?? '').split(',').filter(Boolean),
      rawKey: process.env.GPP_HOST_PACKAGES_DRIVE_KEY,
      tempRoot: process.env.RUNNER_TEMP || os.tmpdir(),
      envFile: process.env.GITHUB_ENV,
    });
    for (const p of packages) console.log(`GPP_HOST_PACKAGE_STAGED id=${p.id} version=${p.version} size=${p.size_bytes} sha256=${p.sha256}`);
  } catch (error) {
    console.error(`GPP_HOST_PACKAGE_STAGING_FAIL: ${error.message}`);
    process.exit(1);
  }
}
