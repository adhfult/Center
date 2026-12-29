"""Make time-ordered, independently replayed synthetic cohorts for forecast_trial.mjs."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import demo
from server import Center, safe_cents


def sample(engine):
    with TemporaryDirectory() as folder:
        store = Path(folder) / "test"
        center = Center(store, engine)
        demo.seed(store, center.binary)
        template = json.loads((store / "signup.json").read_bytes())
        with TemporaryDirectory() as target:
            root = Path(target)
            for i in range(16):
                version = "1" if i % 2 == 0 else "2"
                for j, scenario in enumerate(("stable", "revision", "reversal", "unknown")):
                    item = deepcopy(template)
                    skill = item["skills"][0]
                    skill["name"] = scenario
                    if scenario == "unknown":
                        skill.pop("metadata")
                    else:
                        skill["metadata"]["version"] = version
                    task = item["spec"]["id"] = f"case-{i:02}-{scenario}"
                    high = version == "2"
                    if scenario == "reversal" and i >= 10:
                        high = not high
                    base = 350 if scenario in ("revision", "reversal") and high else 150
                    cents = base + ((i * 31 + j * 7) % 41) - 20
                    item["history"] = demo.history("signup", scenario, "coding", 16 - i, [cents],
                                                   "Synthetic delivery", 1750000000)
                    (root / (task+".json")).write_text(json.dumps(item))
            evaluator = Center(root, engine)
            evaluator.run("doctor")
            tasks = evaluator.state()["tasks"]
            assert len(tasks) == 64 and all(t["work"]["complete"] for t in tasks)
            return safe_cents(sorted(tasks, key=lambda t: t["spec"]["id"]))


if __name__ == "__main__":
    for implementation in ("blood", "rust"):
        print(json.dumps(dict(engine=implementation, tasks=sample(implementation))))
