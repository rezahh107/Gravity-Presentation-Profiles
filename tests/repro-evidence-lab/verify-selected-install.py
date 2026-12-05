#!/usr/bin/env python3
"""WU21: install and compare verified package files without executing vendor code."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def package_files(archive, receipt, plugin, target, extract):
    with archive.open('rb') as stream:
        raw = stream.read()
    p = receipt['package']
    if p['id'] != plugin or len(raw) != p['size_bytes'] or digest(raw) != p['sha256']:
        raise ValueError('Selected archive identity mismatch')
    # Use the verified bytes, not a second potentially different archive read.
    from io import BytesIO
    with zipfile.ZipFile(BytesIO(raw)) as z:
        expected = {}
        names = set()
        directories = []
        for entry in z.infolist():
            name = entry.filename.rstrip('/')
            parts = name.split('/')
            mode = stat.S_IFMT(entry.external_attr >> 16)
            if (not name or '\\' in name or any(x in ('', '.', '..') for x in parts)
                    or parts[0] != plugin or name in names
                    or mode not in (0, stat.S_IFDIR if entry.is_dir() else stat.S_IFREG)):
                raise ValueError('Invalid or duplicate archive member')
            names.add(name)
            if entry.is_dir():
                directories.append(parts[1:])
            else:
                if len(parts) < 2:
                    raise ValueError('Invalid plugin archive root')
                expected['/'.join(parts[1:])] = digest(z.read(entry))
        if plugin + '.php' not in expected:
            raise ValueError('Plugin main file missing')
        if extract:
            if target.exists() or target.is_symlink():
                raise ValueError('Install requires a fresh plugin directory')
            target.mkdir()
            for parts in directories:
                target.joinpath(*parts).mkdir(parents=True, exist_ok=True)
            for name in sorted(expected):
                out = target.joinpath(*PurePosixPath(name).parts)
                out.parent.mkdir(parents=True, exist_ok=True)
                with out.open('xb') as f:
                    f.write(z.read(plugin + '/' + name))
        if not target.is_dir() or target.is_symlink():
            raise ValueError('Installed plugin directory unavailable')
        actual = {}
        for item in target.rglob('*'):
            if item.is_symlink() or not (item.is_file() or item.is_dir()):
                raise ValueError('Invalid installed plugin member')
            if item.is_file():
                actual[item.relative_to(target).as_posix()] = digest(item.read_bytes())
        if actual != expected:
            raise ValueError('Installed package bytes/inventory mismatch')
        return {'plugin': plugin, 'archive_sha256': p['sha256'],
                'profile_sha256': receipt['profile_sha256'], 'file_count': len(actual),
                'tree_sha256': digest(json.dumps(actual, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()),
                'status': 'PASS', 'scope': 'ALL_REGULAR_FILES_AT_CAPTURE'}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['install', 'verify'])
    parser.add_argument('plugin', choices=['gravityforms', 'gravityflow'])
    parser.add_argument('archive', type=Path)
    parser.add_argument('receipt', type=Path)
    parser.add_argument('plugin_directory', type=Path)
    args = parser.parse_args()
    result = package_files(args.archive, json.loads(args.receipt.read_text(encoding='utf-8')),
                           args.plugin, args.plugin_directory, args.mode == 'install')
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()
