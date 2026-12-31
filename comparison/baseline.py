"""Rebuild frozen references without touching public/."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "target"
ASSETS = json.loads((ROOT / "comparison/results/v02.json").read_bytes())["hashes"]
EXPECTED = {
    "public/app.js": ASSETS["current/app.js"],
    "public/app.css": ASSETS["current/app.css"],
    "planning.py": "f16f4263970641a1ea03375fd48c448d9c1f1e7de8d9f547736d71d72c33f9f2",
    "server.py": "12bc05b6abca8a40ea35f0b30ed6fe3449c3e7a66a8dbdf8b6047d197619fb0f",
}


def main():
    dashboard = ROOT / "dashboard"
    TARGET.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=TARGET) as temp:
        stage = Path(temp)
        shutil.copytree(dashboard / "src", stage / "src")
        for file in ("build.mjs", "tsconfig.json", "package.json", "planning.py", "server.py",
                     "reviews.py", "advisor.py", "countercheck.py"):
            shutil.copyfile(dashboard / file, stage / file)
        (stage / "node_modules").symlink_to(dashboard / "node_modules", target_is_directory=True)
        import sys
        sys.path.insert(0, str(dashboard))
        import review_holdout
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v035c.patch"], cwd=stage, check=True, timeout=12)
        frozen = TARGET / "baseline-v035c"
        frozen.mkdir(exist_ok=True)
        for name in review_holdout.MODULES:
            review_holdout.pinned(stage / name, review_holdout.V035C)
            shutil.copyfile(stage / name, frozen / name)
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v035b.patch"], cwd=stage, check=True, timeout=12)
        frozen = TARGET / "baseline-v035b"
        frozen.mkdir(exist_ok=True)
        for name in review_holdout.MODULES:
            review_holdout.pinned(stage / name, review_holdout.V035B)
            shutil.copyfile(stage / name, frozen / name)
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v035-first.patch"], cwd=stage, check=True, timeout=12)
        first = TARGET / "baseline-v035-first"
        first.mkdir(exist_ok=True)
        for name in review_holdout.MODULES:
            review_holdout.pinned(stage / name, review_holdout.V035)
            shutil.copyfile(stage / name, first / name)
        # Rebuild the public 0.3.4 control. Verify each output before using it.
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v034-baseline.patch"], cwd=stage, check=True, timeout=12)
        subprocess.run(["node", "build.mjs"], cwd=stage, check=True, timeout=90)
        report = json.loads((ROOT / "comparison/results/v034.json").read_bytes())
        dest = TARGET / "baseline-v034"
        dest.mkdir(exist_ok=True)
        for name in ("app.js", "app.css", *review_holdout.MODULES):
            browser = name.startswith("app.")
            path = (stage / "public" if browser else stage) / name
            expected = report["hashes"]["current/" + name] if browser else report["release_pins"][name]
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError("0.3.4 reference mismatch for " + name)
            shutil.copyfile(path, dest / name)
        print("Verified 0.3.4 reviewer and browser assets.")
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v034-first.patch"], cwd=stage, check=True, timeout=12)
        first = TARGET / "baseline-v034-first"
        first.mkdir(exist_ok=True)
        for name in review_holdout.MODULES:
            review_holdout.pinned(stage / name, review_holdout.V034)
            shutil.copyfile(stage / name, first / name)
        # The 0.3.3 control was local. Recover it from its verified source
        # snapshot before applying the older reverse patches.
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v033-baseline.patch"], cwd=stage, check=True, timeout=12)
        subprocess.run(["node", "build.mjs"], cwd=stage, check=True, timeout=90)
        report = json.loads((ROOT / "comparison/results/v033.json").read_bytes())
        dest = TARGET / "baseline-v033"
        dest.mkdir(exist_ok=True)
        for name in ("app.js", "app.css", *review_holdout.MODULES):
            browser = name.startswith("app.")
            path = (stage / "public" if browser else stage) / name
            expected = report["hashes"]["current/" + name] if browser else report["release_pins"][name]
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError("0.3.3 reference mismatch for " + name)
            if not (dest / name).exists() or (dest / name).read_bytes() != path.read_bytes():
                shutil.copyfile(path, dest / name)
        print("Verified 0.3.3 reviewer and browser assets.")
        for suffix, pins in (("first", review_holdout.V033), ("prompt", review_holdout.V033_PROMPT)):
            destination = TARGET / f"baseline-v033-{suffix}"
            destination.mkdir(exist_ok=True)
            for name in review_holdout.MODULES:
                review_holdout.pinned(stage / name, review_holdout.V033_RELEASE)
                shutil.copyfile(stage / name, destination / name)
            subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                            ROOT / f"comparison/v033-{suffix}.patch"], cwd=destination, check=True, timeout=12)
            for name in review_holdout.MODULES:
                review_holdout.pinned(destination / name, pins)
        # Recover the exact v0.3.2 release before replaying its historical patches.
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v032-baseline.patch"], cwd=stage, check=True, timeout=12)
        subprocess.run(["node", "build.mjs"], cwd=stage, check=True, timeout=90)
        report = json.loads((ROOT / "comparison/results/v032.json").read_bytes())
        dest = TARGET / "baseline-v032"
        dest.mkdir(exist_ok=True)
        for name in ("app.js", "app.css", *review_holdout.MODULES):
            browser = name.startswith("app.")
            path = (stage / "public" if browser else stage) / name
            expected = report["hashes"]["current/" + name] if browser else report["release_pins"][name]
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError("0.3.2 reference mismatch for " + name)
            if not (dest / name).exists() or (dest / name).read_bytes() != path.read_bytes():
                shutil.copyfile(path, dest / name)
        print("Verified shipped reviewer and browser assets for v032.")
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v032-first.patch"], cwd=stage, check=True, timeout=12)
        first = TARGET / "baseline-v032-first"
        first.mkdir(exist_ok=True)
        for name in review_holdout.MODULES:
            review_holdout.pinned(stage / name, review_holdout.V032)
            shutil.copyfile(stage / name, first / name)
        # Recover the shipped 0.3.1 bundle before applying its older patches.
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v031-baseline.patch"], cwd=stage, check=True, timeout=12)
        subprocess.run(["node", "build.mjs"], cwd=stage, check=True, timeout=90)
        report = json.loads((ROOT / "comparison/results/v031.json").read_bytes())
        for name in ("app.js", "app.css", "advisor.py", "countercheck.py", "reviews.py"):
            browser = not name.endswith(".py")
            path = (stage / "public" if browser else stage) / name
            digest = report["hashes"]["current/" + name] if browser else report["release_pins"][name]
            if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError("0.3.1 reference mismatch for " + name)
            dest = TARGET / ("baseline-v031" if browser else "baseline-v031-release")
            dest.mkdir(exist_ok=True)
            if not (dest / name).exists() or (dest / name).read_bytes() != path.read_bytes():
                shutil.copyfile(path, dest / name)
        print("Verified shipped reviewer and browser assets for v031.")
        latest = json.loads((ROOT / "comparison/results/v021.json").read_bytes())["hashes"]
        expected = {
            "public/app.js": latest["current/app.js"],
            "public/app.css": latest["current/app.css"],
            "planning.py": "16c062e8dbf6e52f1d221c27223618f11d27be9930c1f0b39e89a64baf6fd126",
            "server.py": "c33ba764d96444dbfc748150d372ac40b6d0cb6c5bc904dcfb17f51d89062ac2",
        }
        v022 = json.loads((ROOT / "comparison/results/v022.json").read_bytes())["hashes"]
        reference022 = {
            "public/app.js": v022["current/app.js"],
            "public/app.css": v022["current/app.css"],
            "planning.py": expected["planning.py"],
            "server.py": "bef316c811be82acb51bf5695feff48fc0171ce82d8300be39706d8b14eb922c",
        }
        v03 = json.loads((ROOT / "comparison/results/v03.json").read_bytes())
        reference03 = {
            "public/app.js": v03["hashes"]["current/app.js"],
            "public/app.css": v03["hashes"]["current/app.css"],
            "planning.py": expected["planning.py"],
            "server.py": "90a4c63c3592e09d1cb920188b3f1171b1c5617bcf39781686a5de7f797cdf68",
            "advisor.py": v03["release_pins"]["advisor.py"],
            "reviews.py": v03["release_pins"]["reviews.py"] if "reviews.py" in v03["release_pins"] else
                          "f543fc35809f499bde63c9b2c043932810432859faeb083275140bb45859e05b",
            "countercheck.py": v03["release_pins"]["countercheck.py"],
        }
        # Preserve the exact first blind trial before any known-case corrections.
        subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                        ROOT / "comparison/v031-first.patch"], cwd=stage, check=True, timeout=12)
        original = TARGET / "baseline-v031"
        original.mkdir(exist_ok=True)
        for name in ("advisor.py", "countercheck.py", "reviews.py"):
            review_holdout.pinned(stage / name, review_holdout.V031)
            shutil.copyfile(stage / name, original / name)
        for version, reference in (("v03", reference03), ("v022", reference022),
                                   ("v021", expected), ("v02", EXPECTED)):
            subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i",
                            ROOT / f"comparison/{version}-baseline.patch"], cwd=stage, check=True, timeout=12)
            subprocess.run(["node", "build.mjs"], cwd=stage, check=True, timeout=90)
            dest = TARGET / f"baseline-{version}"
            dest.mkdir(exist_ok=True)
            for name, digest in reference.items():
                if hashlib.sha256((stage / name).read_bytes()).hexdigest() != digest:
                    raise ValueError("Reference rebuild mismatch for "+name)
                shutil.copyfile(stage / name, dest / Path(name).name)
            print(f"Verified adapter and browser assets for {version}.")


if __name__ == "__main__":
    main()
