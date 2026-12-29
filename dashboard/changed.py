"""Compare v0.2 and current responses after real writes using the same native binaries."""
import hashlib
import importlib.util
import math
import json
import os
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
import time

import server


def baseline(incremental=False, paired=False, v03=False):
    # Accept only the two frozen modules from the original dashboard release.
    def load(name, expected):
        path = server.HERE.parent / ("target/baseline-v03" if v03 else "target/baseline-v022" if paired else "target/baseline-v021" if incremental else "target/baseline-v02") / (name+".py")
        raw = path.read_bytes()
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError("Unexpected reference adapter bytes")
        spec = importlib.util.spec_from_file_location("original_"+name, path)
        module = importlib.util.module_from_spec(spec)
        exec(compile(raw, str(path), 'exec'), module.__dict__)
        return module

    if incremental:
        old = load("server", "90a4c63c3592e09d1cb920188b3f1171b1c5617bcf39781686a5de7f797cdf68" if v03 else "bef316c811be82acb51bf5695feff48fc0171ce82d8300be39706d8b14eb922c" if paired else "c33ba764d96444dbfc748150d372ac40b6d0cb6c5bc904dcfb17f51d89062ac2")
        old.planning = load("planning", "16c062e8dbf6e52f1d221c27223618f11d27be9930c1f0b39e89a64baf6fd126")
        old.HERE = server.HERE
        return old
    old = load("server", "12bc05b6abca8a40ea35f0b30ed6fe3449c3e7a66a8dbdf8b6047d197619fb0f")
    old.planning = load("planning", "f16f4263970641a1ea03375fd48c448d9c1f1e7de8d9f547736d71d72c33f9f2")
    old.HERE = server.HERE
    old.encode_response = lambda v: json.dumps(old.safe_cents(v), allow_nan=False).encode()
    return old


def equivalent(first, second, elapsed):
    # Native inbox ages are measured at each read in whole seconds.
    for a, b in zip(first["inbox"]["rows"], second["inbox"]["rows"], strict=True):
        if "age_seconds" in a:
            delta = int(b["age_seconds"]) - int(a["age_seconds"])
            if not 0 <= delta <= math.ceil(elapsed):
                return False
            b["age_seconds"] = a["age_seconds"]
    return first == second


def run(engine, counts=(2000, 10000), pairs=6, incremental=False, paired=False, v03=False):
    paired = paired or v03
    incremental = incremental or paired
    old = baseline(incremental, paired, v03)
    with TemporaryDirectory() as root:
        store = Path(root)
        clients = [(m.Center(store, engine), m.encode_response) for m in (old, server)]
        writer = server.Center(store, "rust" if engine == "blood" else "blood")
        writer.run("new", server.HERE.parent / "examples/task.json", server.HERE.parent / "examples/skill.json")
        template = json.loads((store / "brief.json").read_bytes())
        for i in range(1, max(counts)):
            name = template["spec"]["id"] = f"task{i:060d}"
            (store / (name+".json")).write_text(json.dumps(template))
            if i+1 not in counts:
                continue
            reads = [clients[0][0].refresh if paired else clients[0][0].state, clients[1][0].refresh if incremental else clients[1][0].state]
            initial = [read("") for read in reads]
            markers = [r["snapshotId"] for r in initial]
            previous = [{t["spec"]["id"]:t for t in json.loads(server.encode_response(r))["tasks"]} for r in initial]
            del initial
            samples = [[], []]
            base_revision = len(json.loads((store / "brief.json").read_bytes())["history"])
            for j in range(pairs):
                writer.run("evidence", "brief", "decision", "Synthetic", f"Change {j}")
                comparison = None
                pair_start = time.monotonic()
                for k in ((0, 1) if j % 2 == 0 else (1, 0)):
                    c, encode = clients[k]
                    start = time.monotonic()
                    result = reads[k](markers[k])
                    read = time.monotonic()
                    raw = encode(result)
                    end = time.monotonic()
                    assert result["snapshotId"] != markers[k]
                    if paired or (incremental and k):
                        assert result["deltaFrom"] == markers[k] and len(result["tasks"]) == 1
                    else:
                        assert len(result["tasks"]) == i+1
                    assert not result["inbox"]["incomplete"]
                    history = next(t["history"] for t in result["tasks"] if t["spec"]["id"] == "brief")
                    assert len(history) == base_revision + j + 1 and history[-1]["action"] == {"op": "omitted"}
                    markers[k] = result["snapshotId"]
                    samples[k].append([round((end-start)*1000,2), round((read-start)*1000,2), len(raw)])
                    decoded = json.loads(raw)
                    if paired or (incremental and k):
                        del decoded["deltaFrom"]
                        previous[k].update({t["spec"]["id"]:t for t in decoded["tasks"]})
                        decoded["tasks"] = [previous[k][key] for key in decoded.pop("taskOrder")]
                    if comparison is not None:
                        assert equivalent(comparison, decoded, end-pair_start)
                    comparison = decoded
                    del decoded, raw, result
                del comparison
            identity = {}
            if v03:
                identity = dict(baseline="v03", load_end=os.getloadavg()[0],
                                adapters=[hashlib.sha256(Path(m.__file__).read_bytes()).hexdigest()
                                          for m in (old, server)])
            print(json.dumps(dict(engine=engine, tasks=i+1, samples=samples, **identity,
                                  median_ms=[median(r[0] for r in group) for group in samples])), flush=True)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("blood", "rust"))
    parser.add_argument("--incremental", action="store_true")
    parser.add_argument("--paired", action="store_true", help="Compare incremental replies against 0.2.2")
    parser.add_argument("--v03", action="store_true", help="Use the 0.3 native summary adapter as reference")
    args = parser.parse_args()
    run(args.engine, incremental=args.incremental, paired=args.paired, v03=args.v03)
