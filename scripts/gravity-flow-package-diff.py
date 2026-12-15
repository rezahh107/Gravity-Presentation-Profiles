#!/usr/bin/env python3
"""Read-only package delta for gravity-flow-impact.mjs; no extraction or execution."""
import collections
import hashlib
import io
import json
import re
import stat
import sys
import zipfile
from pathlib import Path

MAX_ARCHIVE = 128 * 1024 * 1024
MAX_TOTAL = 512 * 1024 * 1024
MAX_MEMBER = 32 * 1024 * 1024
MAX_FILES = 20000
TEXT = {'.php', '.js', '.mjs', '.css', '.scss', '.json', '.html', '.htm', '.twig', '.txt', '.md', '.xml', '.po', '.pot', '.svg', '.map', '.yml', '.yaml'}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def scan(filename, pattern):
    with open(filename, 'rb') as source:
        raw = source.read(MAX_ARCHIVE + 1)
    if len(raw) > MAX_ARCHIVE:
        raise ValueError('archive exceeds supported size')
    files, seen, version = {}, set(), None
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_FILES or sum(i.file_size for i in entries) > MAX_TOTAL:
            raise ValueError('archive exceeds member/count limits')
        for entry in entries:
            name = entry.filename.rstrip('/')
            parts = name.split('/')
            mode = stat.S_IFMT(entry.external_attr >> 16) if entry.create_system == 3 else 0
            if (parts[0] != 'gravityflow' or any(p in ('', '.', '..') for p in parts)
                    or '\\' in name or ':' in name or any(ord(c) < 32 or ord(c) == 127 for c in name)
                    or entry.orig_filename != entry.filename or name.casefold() in seen
                    or mode not in (0, stat.S_IFDIR, stat.S_IFREG) or entry.flag_bits & 1
                    or entry.file_size > MAX_MEMBER):
                raise ValueError('unsafe, duplicate, encrypted, or oversized ZIP member')
            seen.add(name.casefold())
            if entry.is_dir():
                if mode == stat.S_IFREG or entry.file_size:
                    raise ValueError('invalid ZIP directory')
                continue
            if len(parts) < 2 or mode == stat.S_IFDIR:
                raise ValueError('invalid Gravity Flow file layout')
            rel = '/'.join(parts[1:])
            data = archive.read(entry)  # CRC checked; never extract to disk
            if len(data) != entry.file_size:
                raise ValueError('ZIP member size mismatch')
            if rel == 'gravityflow.php':
                header = data[:8192].decode('utf-8-sig', errors='replace')
                match = re.search(r'^\s*(?:\*\s*)?Version:\s*([^\r\n]+)', header, re.M | re.I)
                version = match.group(1).strip() if match else None
            text = Path(rel).suffix.lower() in TEXT and b'\x00' not in data
            if text:
                try:
                    decoded = data.decode('utf-8-sig')
                except UnicodeDecodeError:
                    text = False
            hits = collections.Counter(m.group(0).lower() for m in pattern.finditer(decoded)) if text else {}
            files[rel] = {'sha256': digest(data), 'size': len(data), 'text_scanned': text, 'hits': hits}
    if not version or 'includes/class-api.php' not in files:
        raise ValueError('Gravity Flow package identity/header missing')
    for rel in files:
        if any('/'.join(rel.split('/')[:i]) in files for i in range(1, len(rel.split('/')))):
            raise ValueError('file/directory path conflict')
    return {'version_header': version, 'archive_sha256': digest(raw), 'size_bytes': len(raw), 'file_count': len(files)}, files


def main():
    if len(sys.argv) != 3:
        raise ValueError('expected two Gravity Flow ZIP paths')
    signals = json.load(sys.stdin)
    if not isinstance(signals, list) or not signals or any(not isinstance(s, str) or not s for s in signals):
        raise ValueError('invalid signal catalog')
    pattern = re.compile(r'(?<![A-Za-z0-9_])(?:' + '|'.join(re.escape(s) for s in sorted(set(signals), key=lambda s: (-len(s), s))) + r')(?![A-Za-z0-9_])', re.I | re.ASCII)
    before, old = scan(sys.argv[1], pattern)
    after, new = scan(sys.argv[2], pattern)
    changes = []
    for path in sorted(old.keys() | new.keys()):
        a, b = old.get(path), new.get(path)
        if a and b and a['sha256'] == b['sha256']:
            continue
        x, y = (a or {}).get('hits', {}), (b or {}).get('hits', {})
        signals_present = sorted(x.keys() | y.keys())
        changes.append({'path': path, 'kind': 'added' if a is None else 'removed' if b is None else 'modified',
                        'before': {k: v for k, v in a.items() if k != 'hits'} if a else None,
                        'after': {k: v for k, v in b.items() if k != 'hits'} if b else None,
                        'signals_present': signals_present,
                        'signal_count_changes': {s: [x.get(s, 0), y.get(s, 0)] for s in signals_present if x.get(s, 0) != y.get(s, 0)}})
    print(json.dumps({'before': before, 'after': after, 'changes': changes}, ensure_ascii=True, sort_keys=True))


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, NotImplementedError) as exc:
        print('Package comparison failed: ' + str(exc), file=sys.stderr)
        sys.exit(2)
