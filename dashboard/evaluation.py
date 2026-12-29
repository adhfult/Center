"""Temporary native comparisons and private single-use experiment records."""
from datetime import datetime, timezone
import json
import os
import stat
import experiments as lab
from pathlib import Path
import tempfile

EXAMPLES = Path(__file__).resolve().parents[1] / "examples/evaluation"
LIMIT = 256 * 1024


def run(center, data, problem):
    sample = data.get("sample")
    if sample in ("quality", "policy") and set(data) == {"op", "sample"}:
        try:
            payload = [(EXAMPLES / f"{sample}-{name}.json").read_bytes()
                       for name in ("cases", "results")]
        except OSError as exc:
            raise problem("Example unavailable. Choose Local files or reinstall the full kit.", 409) from exc
    elif (set(data) == {"op", "cases", "results"}
          and all(isinstance(data[k], str) and data[k].lstrip().startswith("{")
                  for k in ("cases", "results"))):
        # Preserve raw JSON, including exact large integers and duplicate keys, for native validation.
        try:
            payload = [data[k].encode("utf-8") for k in ("cases", "results")]
        except UnicodeError as exc:
            raise problem("Save both JSON files as valid UTF-8.") from exc
    else:
        raise problem("Choose an example or supply the contents of two JSON files.")
    if sum(map(len, payload)) > LIMIT:
        raise problem("Use the CLI to compare files larger than 256 KiB together.", 413)
    with tempfile.TemporaryDirectory() as tmp:
        cases = Path(tmp) / "cases.json"
        results = Path(tmp) / "results.json"
        cases.write_bytes(payload[0])
        results.write_bytes(payload[1])
        try:
            _, text = center.run("evaluate", cases, results, "--json")
        except problem as exc:
            if exc.status == 503:
                raise
            # A native parser error may contain text from a private local fixture.
            raise problem("Check that both files use the same suite, configurations and ordered "
                          "cases. Run evaluate in the CLI for detailed diagnostics.", 409) from exc
    try:
        report = json.loads(text)
        if (not isinstance(report, dict) or report.get("version") not in (1, 2)
                or not isinstance(report.get("variants"), list)
                or not isinstance(report.get("pairs"), list)):
            raise ValueError()
    except ValueError as exc:
        raise problem("This comparison needs the matching version of Center.", 502) from exc
    return lab.enrich(report, lab.parse(payload[1]))

MAX_FILE = 8 * 1024 * 1024


def load(folder):
    path = folder / "experiments.json"
    try:
        info = path.lstat()
    except FileNotFoundError:
        return {}
    try:
        lab.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= MAX_FILE,
                    "Expected a regular experiment file.")
        state = lab.parse(path.read_bytes())
        runs = state["runs"]
        lab.require(isinstance(runs, dict) and state["version"] == 1
                    and state["sha256"] == lab.digest(runs), "Experiment history changed.")
        for key, record in runs.items():
            suite = record["suite"]
            lab.require(key == suite["run_id"] and "created" in record
                        and isinstance(record["practice"], bool), "Invalid run.")
            design = record.get("design")
            lab.check_design(suite, design)
            if "report" in record:
                lab.checked(suite, record["results"], record["report"], record["ballot"], record["key"], design)
                if "review" in record:
                    lab.require(record["review"]["report_sha256"] == lab.digest(record["report"]),
                                "Invalid review.")
            else:
                lab.require(set(record) - {"design"} == {"created", "suite", "practice"}, "Incomplete run.")
        return runs
    except (KeyError, ValueError, TypeError, AttributeError, RecursionError) as exc:
        raise lab.Invalid("Experiment history changed. Restore a verified backup.") from exc


def persist(folder, runs):
    raw = lab.encoded(dict(version=1, runs=runs, sha256=lab.digest(runs)))
    lab.require(len(raw) <= MAX_FILE, "Experiment history is full. Use the CLI for additional runs.")
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as temp:
        try:
            temp.write(raw)
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(temp.name, folder / "experiments.json")
            fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def summary(runs, active):
    index, history, prior = [], [], {}
    selection = runs.get(active)
    selected_design = lab.design_id(selection["suite"], selection.get("design")) if selection else None
    for key, record in sorted(runs.items(), key=lambda item: item[1]["created"]):
        suite = record["suite"]
        same = bool(selection and record["practice"] == selection["practice"] and lab.design_id(suite, record.get("design")) == selected_design)
        index.append(dict(id=key, name=suite["id"], version=suite["dataset_version"],
                          created=record["created"], practice=record["practice"], same=same,
                          status="Reviewed" if "review" in record else
                          "Scored" if "report" in record else "Collecting"))
        if same and "report" in record:
            report = record["report"]
            for row in report["variants"]:
                item = lab.history_row(report, row, record.get("review", {}), prior.get(row["id"]))
                prior[row["id"]] = item
                history.append(item)
    response = dict(runs=index[::-1], history=history)
    if selection:
        suite = selection["suite"]
        review = selection.get("review")
        study = selection.get("design", {}).get("study")
        warning = ("Practice uses invented answers and cannot suggest a choice."
                   if selection["practice"] else lab.source_warning(study))
        if review and warning and review.get("recommended"):
            review = dict(review, recommended=[], reason=warning)
        response["active"] = dict(id=active, sha256=lab.digest(suite), cases=len(suite["cases"]),
                                  configurations=suite["configurations"], metrics=suite["metrics"],
                                  study=study, source_warning=warning,
                                  report=selection.get("report"), review=review)
    return response


def practice_samples(suite, design):
    # Never attach a new identity to imported results. This exercise is restricted
    # to bundled synthetic fixtures, with no experimental recommendation.
    base = lab.parse((EXAMPLES / "quality-cases.json").read_bytes())
    lab.require(lab.digest(base) == lab.digest({k: v for k, v in suite.items()
                                               if k not in ("run_id", "dataset_version", "metrics")}),
                "Practice example changed. Start a fresh practice run.")
    samples = lab.template(suite, design)
    fixture = lab.parse((EXAMPLES / "quality-results.json").read_bytes())
    for row, original in zip(samples["variants"], fixture["variants"], strict=True):
        for sample, value in zip(row["samples"], original["samples"], strict=True):
            sample.update(value, completed=True)
            if lab.assisted(design):
                sample["operator_ms"] = 100
                sample["elapsed_ms"] += 100
            for metric in suite["metrics"]:
                sample[metric] = 512 if metric == "context_tokens" else 128
    return samples


def handle(center, data, lock, problem):
    action = data["action"]
    if action == "answers":
        require_fields = {"op", "action", "cases", "sources"}
        lab.require(set(data) == require_fields, "Choose the cases and source map.")
        cases = lab.freeze(lab.parse(data["cases"]), "preview", [])["cases"]
        lab.require(all(isinstance(c["id"], str) and c["id"] for c in cases)
                    and len({c["id"] for c in cases}) == len(cases),
                    "Give every question a unique case ID.")
        sources = lab.source_map(cases, lab.parse(data["sources"]))
        lab.require(sources, "Choose a source map to review repeated answers.")
        return dict(groups=lab.answer_groups(cases, sources))
    fields = {"list": ["id"], "freeze": ["cases", "version", "metrics"],
              "repeat": ["id"], "download": ["id", "file"], "practice": ["id"],
              "score": ["id", "results"], "review": ["id", "votes", "reviewer"]}
    if action == "freeze":
        fields[action] += [k for k in ("objective", "families_reviewed", "limits", "minimum_gain", "sources", "independent_answers")
                           if k in data]
    mutate = action in ("freeze", "repeat", "practice", "score", "review")
    lab.require(action in fields and set(data) == {"op", "action", *fields[action],
                *(["confirm"] if mutate else [])} and (not mutate or data["confirm"] is True),
                "Review the requested experiment change first.")
    key = data.get("id", "")
    with lock(center.store) as folder:
        runs = load(folder)
    if action == "list":
        return summary(runs, key)
    previous = runs.get(key)
    lab.require(action == "freeze" or previous, "Choose a saved run.")
    if action == "download":
        files = {"cases": previous["suite"], "template": lab.template(previous["suite"], previous.get("design"))}
        if "report" in previous:
            files.update({name: previous[name] for name in ("report", "ballot", "results")})
        lab.require(data["file"] in files, "Choose an available file.")
        return dict(text=lab.encoded(files[data["file"]]).decode())

    def evaluate(suite, samples):
        return run(center, dict(op="evaluate", cases=lab.encoded(suite).decode(),
                                results=lab.encoded(samples).decode()), problem)

    if action in ("freeze", "repeat"):
        if action == "freeze":
            practice = data["cases"] == "practice"
            source = ((EXAMPLES / "quality-cases.json").read_bytes() if practice else data["cases"])
            suite = lab.freeze(lab.parse(source), data["version"], data["metrics"])
            sources = lab.parse(data["sources"]) if "sources" in data else None
            lab.require("sources" not in data or (not practice and isinstance(sources, dict)),
                        "Supply a source map for imported cases only.")
            design = lab.bind(suite, data.get("objective", "raw"), data.get("families_reviewed", False),
                              data.get("limits"), data.get("minimum_gain", 5), sources,
                              data.get("independent_answers"))
        else:
            source = previous["suite"]
            practice = previous["practice"]
            suite = lab.freeze({k: v for k, v in source.items()
                                if k not in ("run_id", "dataset_version", "metrics")},
                               source["dataset_version"], source["metrics"])
            old = previous.get("design", {}).get("study", {})
            design = lab.bind(suite, **{k: old[k] for k in
                              ("objective", "families_reviewed", "limits", "minimum_gain", "sources", "independent_answers") if k in old})
        evaluate(suite, lab.template(suite, probe=True))
        key = suite["run_id"]
        previous = None
        record = dict(suite=suite, design=design, created=datetime.now(timezone.utc).isoformat(), practice=practice)
    else:
        suite = previous["suite"]
        record = previous.copy()
        if action in ("score", "practice"):
            lab.require("report" not in previous and (action == "practice") == previous["practice"],
                        "Choose a run that is still collecting results.")
            design = previous.get("design")
            samples = practice_samples(suite, design) if action == "practice" else lab.parse(data["results"])
            record.update(lab.scored(suite, samples, evaluate, design), results=samples)
            lab.require(len(lab.encoded(record["ballot"])) <= 150 * 1024,
                        "Use the CLI for this large review ballot.")
        else:
            lab.require("report" in record and "review" not in record, "Choose an unreviewed score.")
            review = lab.review(record["report"], record["ballot"], record["key"],
                                lab.parse(data["votes"]), data["reviewer"])
            if record["practice"]:
                review.update(recommended=[], reason="Practice only. These are invented measurements.")
            record["review"] = review
    # Native evaluation takes the same workspace lock. Compare-and-swap the
    # selected record under lock afterwards, preserving unrelated writers.
    with lock(center.store, create=True) as folder:
        current = load(folder)
        lab.require(current.get(key) == previous, "Run changed. Refresh before continuing.")
        current[key] = record
        persist(folder, current)
    return summary(current, key)


def experiment(center, data, lock, problem):
    try:
        return handle(center, data, lock, problem)
    except lab.Invalid as exc:
        raise problem(str(exc), 409) from exc
    except (KeyError, ValueError, AttributeError, TypeError, RecursionError) as exc:
        raise problem("Check the experiment file format and required fields.", 409) from exc
