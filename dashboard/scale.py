"""Compare full and conditional background responses on the same synthetic store."""
import json
from pathlib import Path
from statistics import median
import tempfile
import time

from server import Center, HERE, safe_cents


def measure(center, count):
    def request(marker):
        start = time.perf_counter()
        reply = center.dispatch(dict(op="state", ifCurrent=marker))
        body = json.dumps(safe_cents(reply)).encode()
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


def checkpoint(center, other):
    before = center.fingerprint()
    exported = center.dispatch(dict(op="recovery", action="checkpoint"))
    result = other.dispatch(dict(op="recovery", action="compare", **exported))
    assert result["current"] == result["previous"] == 2000 and not result["changes"]
    assert before == center.fingerprint()
    print(center.backend, "to", other.backend, "matched 2000 tasks, checkpoint bytes",
          len(exported["checkpoint"]), flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        store = Path(root)
        a, b = (Center(store, engine) for engine in ("blood", "rust"))
        a.run("new", HERE.parent / "examples/task.json", HERE.parent / "examples/skill.json")
        template = json.loads((store / "brief.json").read_bytes())
        for i in range(1, 2000):
            # Use maximum-length IDs and intentionally identical goals.
            name = template["spec"]["id"] = f"task{i:060d}"
            (store / (name + ".json")).write_text(json.dumps(template))
            if i in (499, 1999):
                for center in (a, b):
                    measure(center, i + 1)
        checkpoint(a, b)
        checkpoint(b, a)
