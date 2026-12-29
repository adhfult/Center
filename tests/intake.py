"""Exercise both release binaries with synthetic private stores only."""

import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "schemas/v1"


def read(path):
    return json.loads(path.read_text())


def exercise(binary, other, work):
    store = work / "tasks"

    def run(*args, status=0, stdin="", exe=binary):
        result = subprocess.run(
            [exe, *args], input=stdin, capture_output=True, text=True,
            cwd=work, env={**os.environ, "CENTER_DIR": str(store)}, timeout=10,
        )
        assert result.returncode == status, (exe, args, result)
        return result.stdout

    run("init", "cancel", stdin="memo\nabc\n\n\n", status=1)
    assert not (work / "cancel").exists()
    run("init", "guided", stdin="memo\nabc\nRésumé\nDRAFT\n")
    assert read(work / "guided/task.json")["goal"] == "Résumé"
    run("init", "--json", FIX / "init.valid.json", "json")
    run("init", "--json", FIX / "init.invalid.json", "bad", status=1)
    assert read(work / "json/task.json") == read(FIX / "task.valid.json")
    assert read(work / "json/skill-1.json") == read(FIX / "skill.valid.json")
    assert not store.exists(), "init should not lock or initialize storage"
    drafts = []
    for name in ("research", "review", "memo", "experiment"):
        run("init", "--template", name, name, name)
        task, pack = (work / name / f for f in ("task.json", "skill-1.json"))
        drafts.append((read(task), read(pack)))
        assert read(task)["budget_cents"] == 0
        assert read(task)["approval_gates"] == ["read"]
        assert run("validate", task, pack, exe=other) == "valid\n"
    assert not list(store.glob("*.json"))
    run("init", "--template", "memo", "overwrite", "memo", status=1)
    assert read(work / "memo/task.json")["id"] == "memo"
    run("validate", FIX / "task.invalid.json", pack, status=1)
    run("validate", task, FIX / "skill.invalid.json", status=1)
    run("validate", task, pack, pack, status=1)

    raw = work / "candidate.json"
    raw.write_text('["research","r",null,null]')
    run("init", "--json", raw, "bad", status=1)
    raw.write_text('["foreign","purpose",null]')
    run("pack", "import", raw, "bad", status=1)
    for key in ("name", "audience", "output"):
        raw.write_text(pack.read_text().replace(f'"{key}":', f'"{key}":"dup","{key}":'))
        run("validate", task, raw, status=1)
    raw.write_text(r'{"name":"bad","purpose":"x","script":[{"x":0,"\u0078":1}]}')
    run("pack", "import", raw, "bad", status=1)
    assert not (work / "bad").exists()
    raw.write_text(json.dumps({
        "name": "foreign", "description": "Review locally", "permissions": ["write", "publish"],
        "tools": ["shell"], "script": "touch RAN", "url": "https://example.invalid",
        "nested": {"allowed_tools": ["spend"]}, "tests": ["touch RAN"],
    }))
    run("pack", "import", raw, "imported")
    imported = work / "imported/skill-draft.json"
    assert read(imported) == {
        "name": "foreign", "purpose": "Review locally", "permissions": [], "inputs": [],
        "tools": [], "outputs": [], "tests": [], "cost_estimate_cents": 0,
    }
    run("new", task, imported, status=1, exe=other)
    assert not (work / "RAN").exists() and not list(store.glob("*.json"))

    bad = read(pack)
    bad["metadata"]["output_checks"][0]["test"] = "missing"
    raw.write_text(json.dumps(bad))
    run("new", task, raw, status=1)
    bad = read(pack)
    bad["metadata"]["version"] = "2"
    bad["permissions"] = ["write", "spend", "write"]
    bad["tools"].append("other")
    bad["tests"].append(bad["tests"][0])
    bad["outputs"].append("new")
    raw.write_text(json.dumps(bad))
    diff = json.loads(run("pack", "diff", pack, raw))
    assert diff["added"] == ["other/spend", "other/write", "supplied/spend", "supplied/write"]
    assert diff["removed"] == ["supplied/read"]
    assert (diff["old_version"], diff["new_version"]) == ("1", "2")
    warnings = run("validate", task, raw)
    for code in ("permission_missing", "duplicate_test", "zero_cost_spend",
                 "duplicate_identifier", "unreferenced_output"):
        assert f"warning {code}" in warnings
    bad["cost_estimate_cents"] = 2
    raw.write_text(json.dumps(bad))
    run("validate", task, raw, status=1)
    bad["metadata"]["max_cost_cents"] = 2
    raw.write_text(json.dumps(bad))
    paid = run("validate", task, raw)
    assert "estimate_above_cap" in paid and "spend_missing" in paid

    run("new", task, pack, exe=other)
    pack.write_text(raw.read_text())
    run("request", name, name, "local", "supplied", "read", "PRIVATE", status=2)
    run("evidence", name, "quote", "PRIVATE", "PRIVATE")
    snapshot = json.loads(run("inspect", name, exe=other))
    assert snapshot["skills"][0] == drafts[-1][1]
    before = (store / f"{name}.json").read_bytes()
    run("repeat", name, "fresh", "again")
    assert (store / f"{name}.json").read_bytes() == before
    assert not (store / "fresh.json").exists()
    fresh = read(work / "again/task.json")
    assert fresh["id"] == "fresh" and fresh["allowed_tools"] == {} and fresh["budget_cents"] == 0
    assert "PRIVATE" not in "".join(p.read_text() for p in (work / "again").glob("*"))
    assert read(work / "again/skill-1.json")["tests"] == drafts[-1][1]["tests"]
    return drafts, diff, warnings, paid


if __name__ == "__main__":
    bins = [Path(s).resolve() for s in sys.argv[1:]] or [
        ROOT / "target/release/center", ROOT / "target/release/center-blood",
    ]
    with TemporaryDirectory() as first, TemporaryDirectory() as second:
        assert exercise(*bins, Path(first)) == exercise(*reversed(bins), Path(second))
    print("Intake checks passed in both directions")
