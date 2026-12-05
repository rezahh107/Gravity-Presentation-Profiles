#!/usr/bin/env python3
"""Filesystem-only tests of the existing selected acquisition and shared consumer wrapper.
No network, WordPress bootstrap, vendor code, or simulated runtime acceptance.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
LAB = ROOT / 'tests/repro-evidence-lab'


def check(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(args, env, reject=None):
    result = subprocess.run([str(x) for x in args], env=env, text=True, capture_output=True, timeout=30)
    if reject is None:
        check(result.returncode == 0, result.stderr)
    else:
        check(result.returncode != 0 and reject in result.stderr, f'Expected {reject}: {result.stderr}')
    return result.stdout


with tempfile.TemporaryDirectory(prefix='gpp-consumer-boundary-') as name:
    root = Path(name)
    lab = root / 'tests/repro-evidence-lab'
    fixtures = root / 'tests/fixtures/wu21-packages'
    plugins = root / 'wp/wp-content/plugins'
    packages = root / 'packages'
    artifacts = root / 'artifacts'
    for path in (lab, fixtures, plugins, packages, artifacts):
        path.mkdir(parents=True)
    for file in ('selected-package.php', 'selected-consumer-packages.sh', 'verify-selected-install.py'):
        shutil.copyfile(LAB / file, lab / file)
    archive = fixtures / 'synthetic.zip'
    with zipfile.ZipFile(archive, 'w') as z:
        z.writestr('gravityforms/gravityforms.php', b'INERT TEST DATA ONLY')
    data = archive.read_bytes()
    selected = {'id': 'gravityforms', 'version': '1.2.3', 'filename': archive.name,
                'classification': 'SYNTHETIC_NON_EXECUTABLE', 'size_bytes': len(data),
                'sha256': hashlib.sha256(data).hexdigest(), 'source': {'kind': 'repository'}}
    (fixtures / 'selected.json').write_text(json.dumps({'schema_version': '1.0.0', 'packages': [selected, {'id': 'gravityflow'}]}))
    (lab / 'lab-config.json').write_text(json.dumps({'package_profile': 'selected.json'}))
    env = os.environ.copy()
    env['GITHUB_ENV'] = str(root / 'env.txt')
    env.pop('WU21_PACKAGE_INTENT', None)
    cli = root / 'MUST-NOT-BE-EXECUTED.php'
    wrapper = lab / 'selected-consumer-packages.sh'
    args = [root, root / 'wp', cli, packages, artifacts]
    install = ['bash', wrapper, 'install', *args, 'gravityforms']
    capture = ['bash', wrapper, 'capture', *args, 'gravityforms']
    run(install, env, 'Explicit selected consumer intent required')
    env['WU21_PACKAGE_INTENT'] = 'baseline'
    run(['bash', wrapper, 'install', *args, 'gravityflow'], env, 'Invalid selected consumer package set')
    env['WU21_PACKAGE_INTENT'] = 'exploration'
    run(install, env, 'Invalid selected package profile name')
    env['WU21_PACKAGE_INTENT'] = 'baseline'
    receipt = artifacts / 'gravityforms-acquisition.json'
    receipt.write_bytes(b'prior retained receipt')
    run(install, env, 'requires fresh destination')
    check(receipt.read_bytes() == b'prior retained receipt', 'Prior receipt overwritten')
    receipt.unlink()
    archive.write_bytes(bytes([data[0] ^ 1]) + data[1:])
    run(install, env, 'SHA-256 mismatch')
    check(not (packages / 'gravityforms.zip').exists(), 'Invalid archive published')
    check(receipt.exists() and receipt.stat().st_size == 0, 'Failure receipt must not imply success')
    run(install, env, 'requires fresh destination')
    # Fresh disposable state, not an in-place retry after failure.
    packages = root / 'fresh-packages'; packages.mkdir()
    artifacts = root / 'fresh-artifacts'; artifacts.mkdir()
    args = [root, root / 'wp', cli, packages, artifacts]
    capture = ['bash', wrapper, 'capture', *args, 'gravityforms']
    archive.write_bytes(data)
    receipt = artifacts / 'gravityforms-acquisition.json'
    dest = packages / 'gravityforms.zip'
    receipt.write_text(run(['php', lab / 'selected-package.php', 'acquire', root, 'gravityforms', dest], env))
    tree = artifacts / 'gravityforms-install-tree.json'
    tree.write_text(run(['python3', lab / 'verify-selected-install.py', 'install', 'gravityforms', dest, receipt, plugins / 'gravityforms'], env))
    check(json.loads(tree.read_text())['status'] == 'PASS', 'Valid subset install failed')
    check(dest.read_bytes() == data and not (packages / 'gravityflow.zip').exists(), 'Unexpected selected subset')
    runtime = artifacts / 'selected-host-runtime.json'
    runtime.write_bytes(b'prior runtime evidence')
    run(capture, env, 'runtime evidence already exists')
    check(runtime.read_bytes() == b'prior runtime evidence', 'Prior runtime evidence overwritten')
    runtime.unlink()
    main = plugins / 'gravityforms/gravityforms.php'
    contents = main.read_bytes()
    main.write_bytes(bytes([contents[0] ^ 1]) + contents[1:])
    run(capture, env, 'Installed package bytes/inventory mismatch')
    check(not runtime.exists(), 'Invalid installed tree yielded runtime identity')
    check(not cli.exists(), 'Unexpected local runtime fixture')
print('SELECTED_CONSUMER_FILESYSTEM_CONTROLS_PASS positive_subset_install=1 rejecting_controls=8 native_runtime=false network=false')
