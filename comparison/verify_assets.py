"""Verify exact packaged bytes, without extracting paths from a tarball."""
import hashlib
import json
from pathlib import Path
import tarfile

ROOT = Path(__file__).resolve().parent.parent
report = json.loads((ROOT / "comparison/results/v035-release.json").read_bytes())
native = json.loads((ROOT / "comparison/results/v02-native.json").read_bytes())
for arch in ("x86_64", "arm64"):
    path = ROOT / "dist" / f"center-dashboard-linux-{arch}.tar.gz"
    with tarfile.open(path) as archive:
        names = set()
        for entry in archive:
            if not entry.isfile() or entry.name in names:
                raise ValueError("unexpected archive member")
            names.add(entry.name)
            relative = Path(entry.name).relative_to("center")
            if ".." in relative.parts:
                raise ValueError("unexpected archive path")
            source = ROOT / relative
            if str(relative) == "README.md":
                source = ROOT / "dashboard/START.md"
            if arch == "arm64" and str(relative).startswith("target/release/"):
                source = ROOT / ("target/emulated/center-blood" if relative.name == "center-blood"
                                 else "target/aarch64-unknown-linux-gnu/release/center")
            data = archive.extractfile(entry).read()
            if source.read_bytes() != data:
                raise ValueError(f"archive mismatch in {relative}")
            if arch == "x86_64" and str(relative).startswith("target/release/"):
                engine = {"center": "rust", "center-blood": "blood"}[relative.name]
                if hashlib.sha256(data).hexdigest() != native["binary_sha256"][engine]:
                    raise ValueError("Measured executable differs from package")
            if relative.parent in (Path("dashboard"), Path("comparison")) and relative.name in report["release_pins"]:
                if hashlib.sha256(data).hexdigest() != report["release_pins"][relative.name]:
                    raise ValueError("Measured reviewer files differ from package")
            if str(relative) in ("dashboard/public/app.js", "dashboard/public/app.css"):
                if hashlib.sha256(data).hexdigest() != report["hashes"]["current/" + relative.name]:
                    raise ValueError("Measured dashboard differs from package")
        for required in ("dashboard/public/app.js", "dashboard/public/app.css", "dashboard/server.py",
                         "target/release/center-blood", "target/release/center", "comparison/results/v02.json",
                         "comparison/results/v021.json", "docs/v021.md",
                         "comparison/results/v022.json", "docs/v022.md",
                         "comparison/results/v035-release.json", "comparison/results/v035c.json", "comparison/results/v035-replay.json",
                 "comparison/v035c_cases.json", "comparison/v035c_labels.json", "comparison/v035c_support.json",
                 "comparison/results/v035b.json", "comparison/v035b_cases.json",
                 "comparison/v035b_labels.json", "comparison/v035b_support.json",
                 "comparison/results/v035.json", "comparison/results/v035-development.json",
                 "comparison/v035_cases.json", "comparison/v035_labels.json", "comparison/v035_support.json",
                 "comparison/results/v034.json", "comparison/results/v034-initial-navigation.json", "comparison/results/v034-development.json", "comparison/v034_cases.json", "comparison/v034_labels.json",
                         "comparison/v034_support.json", "comparison/results/v033.json", "docs/v035.md", "docs/v034.md", "docs/v033.md",
                         "comparison/results/v033-initial-navigation.json", "comparison/results/v033-interrupted.json",
                         "comparison/v033_cases.json", "comparison/v033_labels.json", "comparison/v033_support.json",
                         "comparison/results/v032.json", "docs/v032.md",
                         "comparison/v032_cases.json", "comparison/v032_labels.json",
                         "comparison/results/v031.json", "docs/v031.md",
                         "comparison/v031_conflicts.json", "comparison/v031_labels.json", "comparison/v031_cases.json",
                         "comparison/results/v03.json", "docs/v03.md", "dashboard/reviews.py",
                         "dashboard/countercheck.py", "comparison/v03_conflicts.json",
                         "dashboard/advisor.py", "comparison/v03_labels.json", "comparison/v03_cases.json",
                         "comparison/results/v02-native.json", "docs/v02.md", "docs/v02-audit.md"):
            if "center/"+required not in names:
                raise ValueError(f"missing {required}")
    print(arch, len(names), "files verified", hashlib.sha256(path.read_bytes()).hexdigest())
