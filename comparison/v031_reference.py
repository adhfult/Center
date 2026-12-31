"""Run the original dashboard reviewer on the 0.3.1 holdout without reading its labels."""
import argparse
import importlib.util
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import review_holdout as trial
import server


def load_reference(initial=False, release=False, first032=False):
    if first032:
        root, pins = ROOT / "target/baseline-v032-first", trial.V032
    elif release:
        root, pins = ROOT / "target/baseline-v031-release", trial.V031_RELEASE
    else:
        root = ROOT / ("target/baseline-v031" if initial else "target/baseline-v03")
        pins = trial.V031 if initial else trial.V031_REFERENCE
    install(root, pins)


def install(root, pins):
    """Install pinned modules in dependency order in a fresh collector process."""
    for name in ("countercheck", "advisor", "reviews"):
        path = root / (name + ".py")
        raw = trial.pinned(path, pins)
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        exec(compile(raw, str(path), "exec"), module.__dict__)
    trial.advisor = server.advisor = sys.modules["advisor"]
    server.reviews = sys.modules["reviews"]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("engine", choices=("blood", "rust"))
    p.add_argument("--alias", required=True)
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--first", type=int, choices=(0,3), required=True)
    p.add_argument("--end", type=int, choices=(3,6), required=True)
    p.add_argument("--send-synthetic", action="store_true", required=True)
    p.add_argument("--initial", action="store_true", help="Reproduce the frozen 0.3.1 blind reviewer")
    a = p.parse_args()
    if a.end - a.first != 3 or not 0 < a.port < 65536:
        p.error("Choose a three-case batch and loopback port")
    load_reference(a.initial)
    trial.collect(a.engine, a.alias, a.port, a.first, a.end, reference=not a.initial, initial=a.initial)
