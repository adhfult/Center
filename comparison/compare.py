"""Compare already-built native matrix drivers. No compiler or network needed here."""
from collections import Counter
from pathlib import Path
from statistics import median
from subprocess import check_output
from time import perf_counter_ns

release = Path(__file__).resolve().parents[1] / "target" / "release"
programs = {"Rust": release / "examples/matrix", "Blood": release / "blood-matrix"}
samples = {name: [] for name in programs}
expected = None
for round_id in range(32):
    for name in (list(programs) if round_id % 2 == 0 else list(reversed(programs))):
        start = perf_counter_ns()
        result = check_output([programs[name]], timeout=2)
        elapsed = perf_counter_ns() - start
        if expected is None:
            expected = result
        if len(result) != 6144 or result != expected or set(result) != set(b"FBPA"):
            raise SystemExit(f"policy mismatch or malformed output from {name}")
        if round_id:
            samples[name].append(elapsed / 1e6)

print("Matching decisions:", dict(Counter(expected.decode("ascii"))))
for name, path in programs.items():
    print(f"{name}: {median(samples[name]):.3f} ms median for launch + matrix + exit, "
          f"{len(samples[name])} samples, {path.stat().st_size:,} bytes")
