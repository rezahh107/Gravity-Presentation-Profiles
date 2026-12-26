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
    const filename = 'common-inbox.newNativeBuild314159.min.js';
    const entrypoint = 'scripts-theme.min.js';
    // The admin/plain builds ship beside the one that the theme entrypoint loads.
    const others = ['common-inbox.themePlain.js', 'common-inbox.adminPlain.js', 'common-inbox.adminBuild.min.js'];
    fs.mkdirSync(path.join(source, rel), { recursive: true });
    const data = Buffer.from('native Grid test bytes, never executed');
    const entry = `chunk=()=>"${filename}";`;
    const files = [[filename, data], [entrypoint, entry], ...others.map(name => [name, 'other ' + name])];
    for (const [name, bytes] of files) fs.writeFileSync(path.join(source, rel, name), bytes);
    const zip = path.join(tmp, 'selected-flow.zip');
    const zipped = spawnSync('zip', ['-qr', zip, 'gravityflow'], { cwd: source, encoding: 'utf8' });
    assert.equal(zipped.status, 0, zipped.stderr);
    const digest = hash(zip);
    const dist = path.join(wpPath, 'wp-content/plugins/gravityflow/assets/js/dist');
    fs.mkdirSync(dist, { recursive: true });
    const target = path.join(dist, filename);
    for (const [name, bytes] of files) fs.writeFileSync(path.join(dist, name), bytes);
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
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differ from the admitted ZIP set/);
    fs.unlinkSync(path.join(dist, 'common-inbox.anotherBuild.js'));

    // A build the front end does not load is still protected.
    for (const name of others) {
      fs.writeFileSync(path.join(dist, name), 'tampered');
      assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differs from admitted ZIP/);
      fs.writeFileSync(path.join(dist, name), 'other ' + name);
    }
    fs.writeFileSync(path.join(dist, entrypoint), entry + others[0]);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differs from admitted ZIP/);
    fs.writeFileSync(path.join(dist, entrypoint), entry);

    fs.unlinkSync(target);
    fs.symlinkSync(path.join(source, rel, filename), target);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /regular file/);
    fs.unlinkSync(target);

    fs.writeFileSync(path.join(dist, 'common-inbox.missingFromZip.js'), data);
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differ from the admitted ZIP set/);
    fs.unlinkSync(path.join(dist, 'common-inbox.missingFromZip.js'));
    assert.throws(() => verifiedCommonInboxBundle(wpPath, options), /differ from the admitted ZIP set/);
    fs.writeFileSync(target, data);

    // The entrypoint must name exactly one admitted bundle.
    for (const [label, text] of [['none', 'chunk=()=>"";'], ['two', `${entry}"${others[2]}"`]]) {
      const ambiguous = path.join(tmp, label + '.zip');
      fs.writeFileSync(path.join(source, rel, entrypoint), text);
      fs.writeFileSync(path.join(dist, entrypoint), text);
      assert.equal(spawnSync('zip', ['-qr', ambiguous, 'gravityflow'], { cwd: source }).status, 0);
      assert.throws(() => verifiedCommonInboxBundle(wpPath,
        { zipPath: ambiguous, expectedZipSha256: hash(ambiguous) }), /exactly one/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
