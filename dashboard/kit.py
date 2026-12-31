"""Bundle explicitly named runtime files, without any operator state or build caches."""
import argparse
import gzip
from pathlib import Path
import tarfile

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ("index.html", "app.css", "app.js", "dm-sans.woff2", "app.js.LEGAL.txt",
          "FONT-LICENSE.txt", "THIRD-PARTY.txt")
DOCS = ("advisor", "workspace", "dashboard", "architecture", "security", "operations", "qualification", "proof", "insights", "planning", "recovery", "upgrade", "results", "software-qualification", "navigation", "activity", "response", "v02", "v02-audit", "v021", "v022", "v03", "v031", "v032", "v033", "v034", "v035", "gambit")


def kit(arch):
    files = {f"dashboard/{name}.py": f"dashboard/{name}.py" for name in ("server", "demo", "verify_kit", "planning", "recovery", "checkpoints", "advisor", "countercheck", "reviews", "evaluation", "experiments", "knowledge", "simulation")}
    files.update({f"docs/{name}.md": f"docs/{name}.md" for name in DOCS})
    files["README.md"] = "dashboard/START.md"
    for name in ("comparison/lab.py", "comparison/repair_text.py", "comparison/pilot.py", "comparison/human_trial.py", "dashboard/advisor_trial.py", "dashboard/critique_trial.py",
                 "dashboard/review_holdout.py", "comparison/v033_cases.json", "comparison/v033_labels.json",
                 "comparison/v033_support.json", "comparison/results/v035-release.json", "comparison/results/v035c.json", "comparison/results/v035-replay.json",
                 "comparison/v035c_cases.json", "comparison/v035c_labels.json", "comparison/v035c_support.json",
                 "comparison/results/v035b.json", "comparison/v035b_cases.json",
                 "comparison/v035b_labels.json", "comparison/v035b_support.json",
                 "comparison/results/v035.json", "comparison/results/v035-development.json",
                 "comparison/v035_cases.json", "comparison/v035_labels.json", "comparison/v035_support.json",
                 "comparison/results/v034.json", "comparison/results/v034-initial-navigation.json", "comparison/results/v034-development.json", "comparison/v034_cases.json", "comparison/v034_labels.json",
                 "comparison/v034_support.json", "comparison/results/v033.json",
                 "comparison/results/v033-initial-navigation.json", "comparison/results/v033-interrupted.json", "comparison/v032_cases.json", "comparison/v032_labels.json",
                 "comparison/results/v032.json", "comparison/v031_cases.json", "comparison/v031_labels.json", "comparison/v031_conflicts.json",
                 "comparison/v03_cases.json", "comparison/v03_labels.json", "comparison/v03_conflicts.json",
                 "comparison/fresh_cases.json", "comparison/fresh_labels.json", "comparison/independent_cases.json", "comparison/independent_labels.json", "comparison/review_cases.json", "comparison/review_key.json",
                 "examples/evaluation/cases.json", "examples/evaluation/results.json",
                 "examples/evaluation/pilot.json"):
        files[name] = name
    for name in ("examples/task.json", "examples/required-tests.json", "examples/skill.json", "examples/preview.json",
                 "comparison/results/qualification-main.json", "comparison/results/software.json",
                 "comparison/results/navigation.json", "comparison/results/navigation-first.json",
                 "comparison/results/navigation-routing.json",
                 "comparison/results/response.json", "comparison/results/v031.json", "comparison/results/v03.json", "comparison/results/v022.json", "comparison/results/v021.json", "comparison/results/v02.json", "comparison/results/v02-native.json", "comparison/results/candidate-response.json",
                 "comparison/results/activity-1.json", "comparison/results/activity-2.json",
                 "comparison/results/activity-repeat-1.json", "comparison/results/activity-repeat-2.json",
                 "comparison/results/activity-diagnostic.json", "comparison/results/activity-ordinary.json",
                 "comparison/results/groups.txt", "comparison/results/writes.txt", "comparison/results/upgraded.json",
                 "comparison/results/release.txt", "comparison/results/arm64-emulated.txt"):
        files[name] = name
    for example in ["quality", "policy"]:
        for part in ["cases", "results"]:
            name = f"examples/evaluation/{example}-{part}.json"
            files[name] = name
    for name in ASSETS:
        files["dashboard/public/" + name] = "dashboard/public/" + name
    for name in ("center", "center-blood"):
        native = "target/release/" + name
        cross = {"center": "target/aarch64-unknown-linux-gnu/release/center",
                 "center-blood": "target/emulated/center-blood"}
        files[native] = cross[name] if arch == "arm64" else native
    for dest, src in files.items():
        path = ROOT / src
        if not path.is_file() or path.resolve() != path:
            raise ValueError("Missing regular build file: " + src)
        if dest.startswith("target/"):
            with path.open("rb") as f:
                header = f.read(20)
            if (header[:6] != b"\x7fELF\x02\x01" or
                    int.from_bytes(header[18:20], "little") != {"arm64": 183, "x86_64": 62}[arch]):
                raise ValueError("Wrong binary architecture: " + src)
    output = ROOT / "dist" / f"center-dashboard-linux-{arch}.tar.gz"
    output.parent.mkdir(exist_ok=True)
    with output.open("wb") as f, gzip.GzipFile(fileobj=f, mode="wb", filename="", mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w|") as tar:
            for dest, src in sorted(files.items()):
                path = ROOT / src
                info = tarfile.TarInfo("center/" + dest)
                info.size = path.stat().st_size
                info.mode = 0o755 if dest.startswith("target/") else 0o644
                with path.open("rb") as stream:
                    tar.addfile(info, stream)
    print(output.name, output.stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arch", choices=["x86_64", "arm64"])
    kit(parser.parse_args().arch)
