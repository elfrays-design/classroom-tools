"""Create separate Windows loopback and MV3 extension ZIP files."""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

MAIL = Path(__file__).resolve().parent
ROOT = MAIL.parents[1]

def pack(path, files, root):
    with ZipFile(path, 'w', ZIP_DEFLATED) as archive:
        for file in sorted(files):
            archive.write(file, file.relative_to(root).as_posix())

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    args.destination.mkdir(parents=True, exist_ok=True)
    mail_files = [file for file in MAIL.rglob('*') if file.is_file()
                  and not {'assets', 'extension', '__pycache__'}.intersection(file.relative_to(MAIL).parts)
                  and not file.name.startswith('.')]
    school_files = [file for file in MAIL.parent.iterdir() if file.is_file()]
    licenses = [file for file in [ROOT / 'THIRD_PARTY_LICENSES.txt'] if file.is_file()]
    pack(args.destination / 'ai-mail-2-local.zip', [*mail_files, *school_files, *licenses], ROOT)
    pack(args.destination / 'ai-mail-2-extension.zip', (MAIL / 'extension').glob('*'), MAIL / 'extension')

if __name__ == '__main__':
    main()
