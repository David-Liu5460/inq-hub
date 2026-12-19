#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

patterns = ['README.md','.gitignore','docs/*.md','docs/schema.sql','compose.yaml',
            'scripts/*.sh','scripts/*.py','deploy/beta','deploy/public/*','server/cmd/ipcert/*.go','deploy/*.example.json','server/migrations/*.sql','server/*.go','server/go.mod','server/go.sum','web/src/*.ts',
            'web/src/*.tsx','web/src/*.css','web/package.json','web/package-lock.json',
            'web/index.html','web/tsconfig.json','web/vite.config.js']
files = sorted(p for pat in patterns for p in Path('.').glob(pat))
with ZipFile('luma-crm.zip', 'w', ZIP_DEFLATED) as archive:
    for p in files:
        archive.write(p, p.as_posix())
with ZipFile('luma-crm.zip') as archive:
    assert archive.testzip() is None
    for p in files:
        assert archive.read(p.as_posix()) == p.read_bytes()
print(f'luma-crm.zip · {len(files)} files verified')
PY
