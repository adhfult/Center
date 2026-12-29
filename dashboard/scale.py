"""Compare full and conditional background responses on the same synthetic store."""
import json
from pathlib import Path
from statistics import median
import tempfile
import time

from server import Center, HERE, encode_response


def measure(center, count):
    def request(marker):
        start = time.perf_counter()
        reply = center.dispatch(dict(op="state", ifCurrent=marker))
        body = encode_response(reply)
        return reply, (time.perf_counter() - start) * 1000, len(body)

    state, _, _ = request("")
    assert len(state["tasks"]) == count and not state["inbox"]["incomplete"]
    key = state["snapshotId"]
    for marker in ("", key):
        times = []
        for _ in range(20):
            reply, elapsed, size = request(marker)
            assert reply == ({"unchanged": True} if marker else state)
            times.append(elapsed)
        print(center.backend, count, "unchanged" if marker else "full", size,
              "bytes, median / p95 ms", round(median(times), 2), round(sorted(times)[18], 2),
              flush=True)


def checkpoint(center, other, count=2000):
    before = center.fingerprint()
    exported = center.dispatch(dict(op="recovery", action="checkpoint"))
    result = other.dispatch(dict(op="recovery", action="compare", **exported))
    assert result["current"] == result["previous"] == count and not result["changes"]
    assert len(result["preview"]["rows"]) == count
    assert all(row["status"] == "unchanged" for row in result["preview"]["rows"])
    assert before == center.fingerprint()
    print(center.backend, "to", other.backend, "matched", count, "tasks, checkpoint bytes",
          len(exported["checkpoint"]), flush=True)


def drill(writer, reader, count):
    before = writer.fingerprint()
    start = time.monotonic()
    saved = writer.dispatch(dict(op="recovery", action="backup", confirm=True))
    assert saved["tasks"] == count and not saved["issues"]
    checked = reader.dispatch(dict(op="recovery", action="verify", id=saved["id"]))
    preview = checked["preview"]
    assert not checked["changes"] and not preview["ledgerChanged"]
    assert len(preview["rows"]) == count and all(row["status"] == "unchanged" for row in preview["rows"])
    assert writer.fingerprint() == before
    restored = reader.dispatch(dict(op="recovery", action="restore", confirm=True, id=saved["id"]))
    dest = Path(restored["path"])
    assert dest != writer.store and restored["tasks"] == count and not restored["issues"]
    assert before == writer.fingerprint()
    for name in before:
        assert (dest / name).read_bytes() == (writer.store / name).read_bytes()
    print(writer.backend, "to", reader.backend, "restored", count, "tasks in",
          round(time.monotonic()-start, 2), "seconds", flush=True)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--large", action="store_true")
    parser.add_argument("--recovery", action="store_true", help="Check native backups instead of timings")
    parser.add_argument("--writer", choices=["blood", "rust"], help="Limit a recovery run to one writer")
    args = parser.parse_args()
    sizes = (1000, 5000, 10000) if args.large else (500, 2000)
    with tempfile.TemporaryDirectory() as root:
        store = Path(root)
        a, b = (Center(store, engine) for engine in ("blood", "rust"))
        a.run("new", HERE.parent / "examples/task.json", HERE.parent / "examples/skill.json")
        template = json.loads((store / "brief.json").read_bytes())
        for i in range(1, max(sizes)):
            # Use maximum-length IDs and intentionally identical goals.
            name = template["spec"]["id"] = f"task{i:060d}"
            (store / (name + ".json")).write_text(json.dumps(template))
            if not args.recovery and i + 1 in sizes:
                for center in (a, b):
                    measure(center, i + 1)
        if args.recovery:
            if args.writer != "rust":
                drill(a, b, max(sizes))
            if args.writer != "blood":
                drill(b, a, max(sizes))
        if args.writer != "rust":
            checkpoint(a, b, max(sizes))
        if args.writer != "blood":
            checkpoint(b, a, max(sizes))
