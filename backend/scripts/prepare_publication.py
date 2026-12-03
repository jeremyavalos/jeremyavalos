"""Prepare the private Railway volume from the supplied edition, without editing it."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unicodedata

EXPECTED_HASH = '02bc772dccb404a3dd14d84a3ef6d4cf9f22b128b9a0cf449eb11280a252ea40'


def prepare(source, destination):
    if hashlib.sha256(source.read_bytes()).hexdigest() != EXPECTED_HASH:
        raise SystemExit('Unexpected source PDF. Use the supplied 875-page edition.')
    if destination.exists():
        raise SystemExit('Output directory already exists. Choose a new directory.')
    os.umask(0o077)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        output = Path(temporary) / 'edition'
        images = output / 'pages'
        images.mkdir(parents=True)
        original = output / 'original.pdf'
        shutil.copyfile(source, original)
        subprocess.run(['pdftoppm', '-scale-to', '1800', '-jpeg', '-jpegopt',
                        'quality=82,optimize=y', str(original), str(images / 'page')], check=True)
        if len(list(images.glob('page-*.jpg'))) != 875:
            raise SystemExit('Unexpected number of rendered pages.')
        raw = subprocess.check_output(['pdftotext', str(original), '-']).decode('utf-8')
        pages = raw.split('\f')
        if len(pages) != 876 or pages[-1].strip():
            raise SystemExit('Unexpected number of searchable pages.')
        index = [
            ' '.join(''.join(char for char in unicodedata.normalize('NFD', page)
                             if not unicodedata.category(char).startswith('M')).lower().split())
            for page in pages[:-1]
        ]
        (output / 'search.json').write_text(json.dumps(index, ensure_ascii=False), encoding='utf-8')
        (output / 'ready').touch()
        output.rename(destination)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 prepare_publication.py SOURCE_PDF PRIVATE_OUTPUT_DIRECTORY')
    prepare(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
