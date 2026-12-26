// Test-only installed-host source proof. An admitted ZIP controls bytes;
// a historical webpack filename or digest does not define compatibility.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const digestFile = file => sha256(fs.readFileSync(file));
const THEME_ENTRYPOINT = 'scripts-theme.min.js';

export function verifiedCommonInboxBundle(wpPath, {
  zipPath = process.env.WU21_FLOW_ZIP,
  expectedZipSha256 = process.env.WU21_FLOW_SHA256,
} = {}) {
  assert.ok(typeof wpPath === 'string' && wpPath, 'WordPress path required');
  assert.match(expectedZipSha256 || '', /^[a-f0-9]{64}$/, 'Admitted package digest required');
  assert.ok(zipPath && fs.lstatSync(zipPath).isFile() && !fs.lstatSync(zipPath).isSymbolicLink(),
    'Staged Flow ZIP must be an ordinary file');
  assert.equal(digestFile(zipPath), expectedZipSha256, 'Admitted Flow ZIP digest changed');
  const dist = path.join(wpPath, 'wp-content/plugins/gravityflow/assets/js/dist');
  const archivePrefix = 'gravityflow/assets/js/dist/';
  const isBundle = name => /^common-inbox\.[a-zA-Z0-9_-]+(?:\.min)?\.js$/.test(name);
  const unzip = (...args) => spawnSync('unzip', args, { encoding: null, maxBuffer: 128 * 1024 * 1024 });
  const listing = unzip('-Z1', zipPath);
  assert.equal(listing.status, 0, 'Admitted Flow ZIP is unreadable: ' + String(listing.stderr || ''));
  const admitted = listing.stdout.toString('utf8').split('\n').filter(name => name.startsWith(archivePrefix))
    .map(name => name.slice(archivePrefix.length)).filter(isBundle).sort();
  // Flow ships separate admin/theme and plain/minified builds. The installed set
  // must be the admitted set, and every member must equal its admitted bytes.
  assert.ok(admitted.length > 0, 'Admitted ZIP contains no native common Inbox bundle');
  assert.deepEqual(fs.readdirSync(dist).filter(isBundle).sort(), admitted,
    'Installed native common Inbox bundles differ from the admitted ZIP set');
  const provenDigest = name => {
    const installed = path.join(dist, name);
    const stat = fs.lstatSync(installed);
    assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'Native Inbox source must be a regular file');
    const archive = unzip('-p', zipPath, archivePrefix + name);
    assert.equal(archive.status, 0,
      'Native Inbox source missing from or unreadable in admitted ZIP: ' + String(archive.stderr || ''));
    assert.ok(archive.stdout?.length > 0, 'Admitted ZIP contains an empty native Inbox source');
    const digest = sha256(archive.stdout);
    assert.equal(digestFile(installed), digest, 'Installed native bundle differs from admitted ZIP bytes');
    return digest;
  };
  const digests = new Map(admitted.map(name => [name, provenDigest(name)]));
  // The front end loads this entrypoint, which names the one bundle it requests.
  provenDigest(THEME_ENTRYPOINT);
  const entrypoint = fs.readFileSync(path.join(dist, THEME_ENTRYPOINT), 'utf8');
  const loaded = admitted.filter(name => entrypoint.includes(`"${name}"`));
  assert.equal(loaded.length, 1, 'Expected exactly one native common Inbox bundle in the theme entrypoint');
  const [filename] = loaded;
  const installed = path.join(dist, filename);
  const digest = digests.get(filename);
  const archiveMember = archivePrefix + filename;
  return { path: installed, sha256: digest, archiveMember };
}
