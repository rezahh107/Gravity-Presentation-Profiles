// Test-only installed-host source proof. An admitted ZIP controls bytes;
// a historical webpack filename or digest does not define compatibility.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const digestFile = file => sha256(fs.readFileSync(file));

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
  const candidates = fs.readdirSync(dist).filter(name => /^common-inbox\.[a-zA-Z0-9_-]+\.js$/.test(name));
  assert.equal(candidates.length, 1, 'Expected exactly one installed native common Inbox bundle');
  const filename = candidates[0];
  const installed = path.join(dist, filename);
  const stat = fs.lstatSync(installed);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'Native Inbox bundle must be a regular file');
  const archiveMember = 'gravityflow/assets/js/dist/' + filename;
  const archive = spawnSync('unzip', ['-p', zipPath, archiveMember], {
    encoding: null, maxBuffer: 128 * 1024 * 1024,
  });
  assert.equal(archive.status, 0,
    'Native Inbox bundle missing from or unreadable in admitted ZIP: ' + String(archive.stderr || ''));
  assert.ok(archive.stdout?.length > 0, 'Admitted ZIP contains an empty native Inbox bundle');
  const digest = sha256(archive.stdout);
  assert.equal(digestFile(installed), digest, 'Installed native bundle differs from admitted ZIP bytes');
  return { path: installed, sha256: digest, archiveMember };
}
