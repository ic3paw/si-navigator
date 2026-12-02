"""Build an installable Zotero XPI with only Python's standard library."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json

root = Path(__file__).resolve().parents[1]
version = json.loads((root / 'manifest.json').read_text())['version']
output = root / 'dist' / f'si-navigator-{version}.xpi'
output.parent.mkdir(exist_ok=True)
files = [root / 'manifest.json', root / 'bootstrap.js']
for folder in ('src', 'locale', 'icons'):
    files.extend(p for p in (root / folder).rglob('*') if p.is_file())
with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
    for path in sorted(files):
        archive.write(path, path.relative_to(root))
print(output)
