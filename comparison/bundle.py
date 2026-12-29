"""Build a reproducible, offline device kit from an explicit source manifest."""
from pathlib import Path
import gzip
import os
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "target"
MANIFEST = ROOT / "comparison/bundle.files"


def prepare(folder):
    for name in MANIFEST.read_text().splitlines():
        src = ROOT / name
        if not src.is_file() or src.resolve() != src or not src.is_relative_to(ROOT):
            raise ValueError("requires a regular source file: " + name)
        dest = folder / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        shutil.copy(src, dest)
    config = folder / ".cargo/config.toml"
    config.parent.mkdir()
    report = subprocess.run(["cargo", "vendor", "--offline", "--locked", "vendor"],
                            cwd=folder, check=True, timeout=90, stdout=subprocess.PIPE)
    config.write_bytes(report.stdout)


def build():
    TARGET.mkdir(exist_ok=True)
    kit = TARGET / "center-arm64.tar.gz"
    with tempfile.TemporaryDirectory(dir=TARGET) as tmp:
        folder = Path(tmp) / "center"
        folder.mkdir()
        prepare(folder)
        output = folder.parent / kit.name
        with output.open("wb") as f, gzip.GzipFile(fileobj=f, mode="wb", mtime=0,
                                                    compresslevel=6, filename="") as gz:
            with tarfile.open(fileobj=gz, mode="w|") as tar:
                for path in sorted(folder.rglob("*")):
                    if path.is_symlink():
                        raise ValueError("unexpected symlink")
                    if path.is_dir():
                        continue
                    info = tar.gettarinfo(str(path), str(path.relative_to(folder.parent)))
                    info.uid = info.gid = info.mtime = 0
                    info.uname = info.gname = ""
                    info.mode = 0o755 if os.access(path, os.X_OK) else 0o644
                    with path.open("rb") as stream:
                        tar.addfile(info, stream)
        output.replace(kit)
    print(kit, kit.stat().st_size, "bytes")


if __name__ == "__main__":
    build()
