"""Fetch the original public challenge archive and local model, checking both before use."""

import hashlib
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]


def obtain(path, url, expected):
    target = path
    if not path.exists():
        target = path.with_suffix(".part")
        with urllib.request.urlopen(url, timeout=120) as src, target.open("wb") as out:
            shutil.copyfileobj(src, out)
    with target.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise RuntimeError(f"Unexpected checksum for {path.name}")
    if path != target:
        target.replace(path)


if __name__ == "__main__":
    data = root / "data"
    data.mkdir(exist_ok=True)
    archive = data / "1797832421911-twiggy_genie_v1.zip"
    # Existing checkouts may still have the original ZIP next to setup.ps1.
    if not archive.exists() and (root / archive.name).is_file():
        archive = root / archive.name
    obtain(
        archive,
        "https://d2ufls9ug2ki79.cloudfront.net/uploaded/" + archive.name,
        "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f",
    )
    with zipfile.ZipFile(archive) as z:
        for name in ("restaurants", "dishes", "intents"):
            item = f"twiggy_genie_v1/{name}.json"
            destination = data / item
            if not destination.exists():
                z.extract(item, data)
            elif destination.read_bytes() != z.read(item):
                raise RuntimeError(
                    f"Local {item} differs from the verified dataset. "
                    "Move the modified file aside before running setup again."
                )
    if "--catalog-only" not in sys.argv:
        obtain(
            root / "runtime/model.gguf",
            "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
            "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        )
    print("Assets verified")
