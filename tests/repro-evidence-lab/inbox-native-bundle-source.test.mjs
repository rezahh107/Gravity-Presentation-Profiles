import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { verifiedCommonInboxBundle } from './inbox-native-bundle-source.mjs';

const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('admitted ZIP byte-parity is source proof; filename/hash changes alone are not incompatibility', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gpp-common-inbox-proof-'));
  try {
    const source = path.join(tmp, 'source');
    const wpPath = path.join(tmp, 'wp');
    const rel = 'gravityflow/assets/js/dist/';
    const filename = 'common-inbox.newNativeBuild314159.js';
    fs.mkdirSync(path.join(source, rel), { recursive: true });
    const data = Buffer.from('native Grid test bytes, never executed');
    fs.writeFileSync(path.join(source, rel, filename), data);
    const zip = path.join(tmp, 'selected-flow.zip');
    const zipped = spawnSync('zip', ['-qr', zip, 'gravityflow'], { cwd: source, encoding: 'utf8' });
    assert.equal(zipped.status, 0, zipped.stderr);
    const digest = hash(zip);
    const dist = path.join(wpPath, 'wp-content/plugins/gravityflow/assets/js/dist');
    fs.mkdirSync(dist, { recursive: true });
    const target = path.join(dist, filename);
    fs.writeFileSync(target, data);
    const options = { zipPath: zip, expectedZipSha256: digest };
    const proof = verifiedCommonInboxBundle(wpPath, options);
    assert.equal(proof.path, target);
    assert.equal(proof.sha256, crypto.createHash('sha256').update(data).digest('hex'));
    assert.equal(proof.archiveMember, rel + filename);

    fs.writeFileSync(target, 'tampered');
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differs from admitted ZIP/);
    fs.writeFileSync(target, data);

    assert.throws(() => verifiedCommonInboxBundle(wpPath,
      { ...options, expectedZipSha256: '0'.repeat(64) }), /digest changed/);
    fs.writeFileSync(path.join(dist, 'common-inbox.anotherBuild.js'), data);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /exactly one/);
    fs.unlinkSync(path.join(dist, 'common-inbox.anotherBuild.js'));

    fs.unlinkSync(target);
    fs.symlinkSync(path.join(source, rel, filename), target);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /regular file/);
    fs.unlinkSync(target);

    fs.writeFileSync(path.join(dist, 'common-inbox.missingFromZip.js'), data);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /missing from or unreadable/);
    fs.unlinkSync(path.join(dist, 'common-inbox.missingFromZip.js'));
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /exactly one/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
