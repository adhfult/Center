"""Preview old Rust single-line controls and optionally verify a fresh workspace copy."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BAD = re.compile("[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]")


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate JSON keys")
    return result


def repair(path):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}\.json", path.name):
        raise ValueError("unexpected task file")
    raw = path.read_bytes()
    doc = json.loads(raw, object_pairs_hook=unique)
    changed = False
    for event, entry in enumerate(doc["history"], 1):
        action = entry["action"]
        if action["op"] != "record":
            continue
        for index in {"stop": (1, 2), "observe": (6,)}.get(action["kind"], ()):
            value = action["args"][index]
            marks = BAD.findall(value)
            if marks:
                changed = True
                print(path.stem, "event", event, action["kind"], "argument", index + 1,
                      " ".join(f"U+{ord(c):04X}" for c in marks))
                action["args"][index] = BAD.sub("?", value)
    return json.dumps(doc, allow_nan=False).encode() if changed else raw


def run(source, dest):
    lock = source / ".lock"
    if source.is_symlink() or not source.is_dir() or lock.is_symlink() or not lock.is_file():
        raise ValueError("select an existing private workspace with its original lock")
    if (source / ".inventory").exists():
        raise ValueError("select a working copy, preserve backup inventories intact")
    if dest and (dest.exists() or dest.is_symlink() or source.resolve() in dest.resolve().parents):
        raise ValueError("select a fresh destination outside the source")
    with lock.open("rb") as guard:
        fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
        files = {}
        for path in source.iterdir():
            if path.name != ".envelopes" and not path.name.endswith(".json"):
                continue
            if path.is_symlink() or not path.is_file():
                raise ValueError("unexpected file in workspace")
            files[path.name] = path.read_bytes() if path.name == ".envelopes" else repair(path)
        if not files:
            raise ValueError("no tasks in workspace")
        if not dest:
            print("Preview only. No files changed.")
            return
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            stage = Path(tmp) / "workspace"
            stage.mkdir(mode=0o700)
            for name, data in files.items():
                (stage / name).write_bytes(data)
            for name in ("center-blood", "center"):
                check = subprocess.run([ROOT / "target/release" / name, "doctor"],
                                       env={"CENTER_DIR": str(stage)}, capture_output=True,
                                       timeout=90)
                if check.returncode:
                    raise ValueError(f"{name} rejected the staged copy. No workspace installed.")
            # Install only after both readers accept the copy on the same filesystem.
            dest.mkdir(mode=0o700)
            stage.replace(dest)
    print("Verified a fresh copy of native tasks and the shared ledger. Defaults excluded.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workspace", type=Path)
    parser.add_argument("--to", type=Path, help="fresh destination, omit for preview")
    args = parser.parse_args()
    try:
        run(args.workspace, args.to)
    except (ValueError, OSError, TypeError, IndexError, KeyError, subprocess.TimeoutExpired) as exc:
        parser.error(str(exc))
