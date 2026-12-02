"""Build an installable Zotero XPI with only Python's standard library."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
import json

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'manifest.json').read_text())
version = manifest['version']
output = root / 'dist' / f'si-navigator-{version}.xpi'
output.parent.mkdir(exist_ok=True)
files = [root / 'manifest.json', root / 'bootstrap.js']
for folder in ('src', 'locale', 'icons'):
    files.extend(p for p in (root / folder).rglob('*') if p.is_file())
with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
    for path in sorted(files):
        archive.write(path, path.relative_to(root))
print(output)

# Upload this beside the XPI in each GitHub release so Zotero can find updates.
application = manifest['applications']['zotero']
release_base = application['update_url'].split('/releases/')[0]
updates = {
    'addons': {
        application['id']: {
            'updates': [{
                'version': version,
                'update_link': f'{release_base}/releases/download/v{version}/{output.name}',
                'update_hash': f'sha256:{sha256(output.read_bytes()).hexdigest()}',
                'applications': {
                    'zotero': {
                        'strict_min_version': application['strict_min_version'],
                        'strict_max_version': application['strict_max_version'],
                    },
                },
            }],
        },
    },
}
update_file = output.parent / 'updates.json'
update_file.write_text(json.dumps(updates, indent=2) + '\n')
print(update_file)
