"""Install a verified, browser-only PDF.js build. No installer code is run."""
from pathlib import Path
from urllib.request import urlopen
from hashlib import sha512
from base64 import b64encode
import io
import sys
import tarfile

VERSION = "6.5.438"
URL = f"https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-{VERSION}.tgz"
DIGEST = "vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=="
DEST = Path(__file__).resolve().parent / "public" / "vendor"
FILES = ("build/pdf.min.mjs", "build/pdf.worker.min.mjs", "LICENSE")

def install(archive):
    if b64encode(sha512(archive).digest()).decode("ascii") != DIGEST:
        raise ValueError("PDF.js archive did not match the pinned digest")
    DEST.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tree:
        for member in FILES:
            with tree.extractfile("package/" + member) as source:
                (DEST / Path(member).name).write_bytes(source.read())
    print("Verified Mozilla PDF.js", VERSION, "and installed the browser files.")

if __name__ == "__main__":
    if len(sys.argv) == 2:
        install(Path(sys.argv[1]).read_bytes())
    else:
        with urlopen(URL, timeout=90) as stream:
            install(stream.read(25_000_000))
