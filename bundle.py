"""Create a deployment archive exclusively from runtime files."""
import tarfile
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
FILES = (
    'server.py','planner.py','rules/print.json',
    'public/index.html','public/app.css','public/mark.svg',
    'public/app.mjs','public/preflight.mjs','public/specimen.mjs','public/readers.mjs',
    'public/vendor/pdf.min.mjs','public/vendor/pdf.worker.min.mjs','public/vendor/LICENSE',
)


def build(destination):
    for name in FILES:
        source = ROOT/name
        if not source.is_file() or source.resolve() != source:
            raise ValueError('Missing or linked file: ' + name)
    with tarfile.open(destination,'w:gz') as archive:
        for name in FILES:
            source = ROOT/name
            info = tarfile.TarInfo(name)
            info.size = source.stat().st_size
            with source.open('rb') as body:
                archive.addfile(info,body)
    with tarfile.open(destination,'r:gz') as archive:
        assert archive.getnames()==list(FILES)
        for name in FILES:
            assert archive.extractfile(name).read() == (ROOT/name).read_bytes()
    print('Verified',len(FILES),'runtime files in',destination.name)


if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path('paperproof.tar.gz'))
