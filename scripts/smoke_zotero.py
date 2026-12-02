"""Run the real plugin in a disposable Zotero profile; never touch the user's library."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import tempfile
from threading import Thread
from zipfile import ZipFile


def fixture_pdf():
    objects = []
    def add(text):
        objects.append(text.encode())
    add('<< /Type /Catalog /Pages 2 0 R >>')
    add('<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    for text, label in [('Supporting information cover', 'S1'),
                        ('Experimental procedure for compound 14', 'S24'),
                        ('1H NMR spectrum of compound 14', 'S86')]:
        number = len(objects) + 1
        add(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {number + 1} 0 R >>')
        stream = f'BT /F1 14 Tf 72 700 Td ({text}) Tj 0 -40 Td ({label}) Tj ET'
        add(f'<< /Length {len(stream)} >>\nstream\n{stream}\nendstream')
    data = b'%PDF-1.4\n'
    offsets = []
    for number, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data += f'{number} 0 obj\n'.encode() + obj + b'\nendobj\n'
    xref = len(data)
    data += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode()
    for offset in offsets:
        data += f'{offset:010} 00000 n \n'.encode()
    return data + f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF'.encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zotero', default='/Applications/Zotero.app/Contents/MacOS/zotero')
    args = parser.parse_args()
    source = Path(__file__).resolve().parents[1]
    subprocess.run(['python3', str(source / 'scripts/build.py')], check=True)
    root = Path(tempfile.mkdtemp(prefix='si-navigator-smoke-'))
    (root / 'profile/extensions').mkdir(parents=True)
    (root / 'data').mkdir()
    (root / 'fixture.pdf').write_bytes(fixture_pdf())
    (root / 'article.html').write_text('<!doctype html><title>Test article</title><a href="fixture.pdf">Supporting information</a>')
    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *_args):
            pass
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(root)))
    Thread(target=server.serve_forever, daemon=True).start()
    prefs = {
        'extensions.zotero.dataDir': str(root / 'data'), 'extensions.zotero.useDataDir': True,
        'extensions.zotero.firstRun2': False, 'extensions.zotero.sync.autoSync': False,
        'extensions.autoDisableScopes': 0, 'extensions.enabledScopes': 15,
        'extensions.si-navigator.autoFetch': False, 'extensions.zotero.repository.autoUpdate': False,
        'extensions.zotero.httpServer.enabled': False, 'browser.shell.checkDefaultBrowser': False,
    }
    (root / 'profile/user.js').write_text('\n'.join(f'user_pref({json.dumps(k)}, {json.dumps(v)});' for k, v in prefs.items()))
    constants = {
        'SMOKE_FIXTURE': str(root / 'fixture.pdf'), 'SMOKE_RESULT': str(root / 'result.json'),
        'SMOKE_URL': f'http://127.0.0.1:{server.server_port}/article.html',
    }
    wrapper = '\n' + '\n'.join(f'var {k} = {json.dumps(v)};' for k, v in constants.items())
    wrapper += '\n' + (source / 'tests/zotero-smoke.js').read_text()
    version = json.loads((source / 'manifest.json').read_text())['version']
    with ZipFile(source / f'dist/si-navigator-{version}.xpi') as archive, ZipFile(root / 'profile/extensions/si-navigator@local.dev.xpi', 'w') as out:
        for name in archive.namelist():
            out.writestr(name, archive.read(name) + (wrapper.encode() if name == 'bootstrap.js' else b''))
    print(f'Temporary profile and log: {root}', flush=True)
    try:
        with (root / 'launch.log').open('w') as log:
            process = subprocess.Popen([args.zotero, '-no-remote', '-profile', str(root / 'profile'), '-ZoteroDebugText'], stdout=log, stderr=subprocess.STDOUT)
            try:
                process.wait(timeout=60)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=10)
                raise SystemExit(f'Smoke test timed out. See {root / "launch.log"}')
        result = json.loads((root / 'result.json').read_text())
        print(json.dumps(result, indent=2))
        if not result.get('passed'):
            raise SystemExit(1)
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
