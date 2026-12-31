"""Paired proposal evaluations. Only synthetic CLI runs install the observer."""
import argparse
from collections import Counter
import hashlib
import json
import random
import subprocess
import sys
from statistics import median
from unittest.mock import patch

from v031_reference import ROOT, install, trial
from v032_report import consistency
from v033 import ENGINES, load, lost_support, check_citations
from v034 import SUPPORT as OLD_SUPPORT
import navigation_report

OUT = ROOT / "target/v035"
BASE = ROOT / "target/baseline-v034"
SUPPORT = {"v035_support.json": "10bd1210c76c5e3046b17c72d7feb6a41218a2ec6f1ed77275b2b99bc2e54c7c"}
BUILDS = {"v034": trial.V035_REFERENCE, "v035": trial.V035, "known": trial.V035_KNOWN}


RETEST = {"v034": trial.V035B_REFERENCE, "v035": trial.V035B,
          "known": trial.V035B_KNOWN, "older": trial.V035B_REGRESSION}
FIRST = ROOT / "target/baseline-v035-first"
RECHECK = ROOT / "target/v035b"
FROZEN = ROOT / "target/baseline-v035b"
FINAL = {"v034": trial.V035C_REFERENCE, "v035": trial.V035C}
FINAL_DIR = ROOT / "target/v035c"
FINAL_TRIAL = ROOT / "target/baseline-v035c"
KEYS = {"v035c": {"v035c_support.json": "1c93a20e592b217d422cdd3185dcee369c54381a79d0ac897c87eceac0a8fce3"},
        "v034": OLD_SUPPORT, "v035": SUPPORT,
        "v035b": {"v035b_support.json": "3e97a53b81ed7bc9dee38444724943dd78a2255131df57f5292c2d689c9ef153"}}


def configuration(retest):
    if retest == "final":
        return FINAL_DIR, FINAL, FINAL_TRIAL
    return (RECHECK, RETEST, FROZEN) if retest else (OUT, BUILDS, FIRST)


def suite_for(version, retest):
    if retest == "final":
        return "v035c"
    if version == "older" or (version == "known" and not retest):
        return "v034"
    return "v035b" if retest and version != "known" else "v035"


def diagnose(module, payload, reply, result):
    """Run only after the production decoder validated all choices.

    Save numeric IDs, the closed verdict and the local reason. No proposal text,
    prompts or unrestricted model output are copied into the observation.
    """
    stages = []
    for key, label in payload["criteria"].items():
        item = reply[key]
        choices = module.details(label)
        focus = choices.index(item["focus"]) if isinstance(item, dict) else 0
        decision = item["decision"] if isinstance(item, dict) else item
        pos, word = decision.split()
        stages.append(dict(candidates=list(map(int, module.candidates(label, payload["proposal"]))),
                           focus=focus, line=int(pos), verdict=module._VERDICTS[word],
                           guard=result["support"][key]["reason"]))
    return stages


def collect(args):
    _, builds, source = configuration(args.retest)
    pins = builds[args.version]
    root = BASE if args.version == "v034" else source
    if root != trial.HERE:
        install(root, pins)
    module = trial.advisor
    decode = module.compact_review
    trace = []

    def observed(reply, payload, *, wire):
        result = decode(reply, payload, wire=wire)
        trace.append((payload, reply, result))
        return result

    # One fresh process per batch, one synchronous request per fixture.
    with patch.object(module, "compact_review", observed):
        trial.collect_batch(args.engine, "center-review", 18585, args.first, args.first + 3,
                            pins, root, suite_for(args.version, args.retest),
                            diagnostic=lambda: diagnose(module, *trace.pop()))
    if trace:
        raise ValueError("Unmatched inference observation")


def decode_trace(module, case, row):
    payload = dict(mode="critique", proposal=module.passage_map(case[0]),
                   criteria=dict(zip(trial.IDS, case[1:], strict=True)))
    words = {v:k for k,v in module._VERDICTS.items()}
    reply = {}
    for (key, label), item in zip(payload["criteria"].items(), row["diagnostic"], strict=True):
        decision = f'{item["line"]} {words[item["verdict"]]}'
        choices = module.details(label)
        if len(choices) > 1:
            decision = dict(focus=choices[item["focus"]], decision=decision)
        reply[key] = decision
    result = module.compact_review(reply, payload, wire=True)
    return payload, reply, result


def verify_trace(module, case, row):
    if row["error"] is not None:
        if row["diagnostic"] is not None:
            raise ValueError("Failed request has a trace")
        return
    payload, reply, result = decode_trace(module, case, row)
    actual = diagnose(module, payload, reply, result)
    if (json.dumps(actual, sort_keys=True) != json.dumps(row["diagnostic"], sort_keys=True)
            or row["answers"] != [result["ratings"][k] for k in trial.IDS]
            or row["passages"] != trial.cited_lines(payload, result)):
        raise ValueError("Inconsistent review trace")


def classify(expected, witness, answer, record):
    """First observable mismatch. Never infer the model's internal reasoning."""
    if record is None:
        return "failed"
    if answer[0] == expected and (expected != "a" or witness == record["line"]):
        return "correct"
    if expected == "a" and witness not in record["candidates"]:
        return "retrieval"
    if expected == "a" and witness != record["line"]:
        return "selection"
    if record["verdict"] != answer:
        return "guard_override"
    if answer == "addressed":
        return "unsupported_accepted"
    return "verdict"


def evaluate(engine, version, rows, module, retest=False):
    pins = configuration(retest)[1][version]
    suite = suite_for(version, retest)
    order = list(range(12))
    random.Random({"v034":304, "v035":305, "v035b":306, "v035c":307}[suite]).shuffle(order)
    if len(rows) != 12 or any(r["engine"] != engine or r["pins"] != pins or r["case"] != i
                              or r["model"] != "center-review" for i,r in zip(order, rows)):
        raise ValueError("Wrong reviewer, model or fixture order")
    refs = KEYS[suite]
    score = check_citations([{k:v for k,v in r.items() if k != "diagnostic"} for r in rows],
                            suite, refs, pins)
    cases = json.loads(trial.pinned(trial.ROOT / f"{suite}_cases.json", pins))
    labels = json.loads(trial.pinned(trial.ROOT / f"{suite}_labels.json", pins))
    evidence = json.loads(trial.pinned(trial.ROOT / f"{suite}_support.json", refs))
    counts = Counter()
    changes = Counter()
    for row in rows:
        i = row["case"]
        verify_trace(module, cases[i], row)
        for expected, witness, answer, item in zip(labels[i], evidence[i], row["answers"] or [None]*3,
                                                    row["diagnostic"] or [None]*3, strict=True):
            counts[classify(expected, witness, answer, item)] += 1
            if item and item["verdict"] != answer:
                changes["helped" if answer[0] == expected else
                        "hurt" if item["verdict"][0] == expected else "still_wrong"] += 1
    return dict(score=score, stages=dict(counts), changed=dict(changes),
                median_ms=median(r["ms"] for r in rows), rows=rows)


def report(retest=False):
    directory, builds, source = configuration(retest)
    previous = json.loads((ROOT / "comparison/results/v034.json").read_bytes())
    for engine, binary in (("blood","center-blood"), ("rust","center")):
        if hashlib.sha256((ROOT / "target/release" / binary).read_bytes()).hexdigest() != previous["native_sha256"][engine]:
            raise ValueError("Native executable changed")
    hashes = previous["inference_sha256"]
    if (directory / "inference.sha256").read_text().splitlines() != [hashes["server"], hashes["gguf"]]:
        raise ValueError("Model or server changed")
    # Load every batch before opening any labels. Save first attempts including errors.
    batches = {v:{e:load(e, v, directory) for e in ENGINES} for v in builds}
    for name in trial.MODULES:
        trial.pinned(BASE / name, previous["release_pins"])
        trial.pinned(source / name, builds["v035"])
    if source != trial.HERE:
        install(source, builds["v035"])
    current = trial.advisor
    install(BASE, builds["v034"])
    reviewers = {}
    agreement = {}
    for v, engines in batches.items():
        module = trial.advisor if v == "v034" else current
        reviewers[v] = {e:evaluate(e, v, rows, module, retest) for e, rows in engines.items()}
        agreement[v] = consistency(reviewers[v], "rows")
    passed = all(not item["differences"] for item in agreement.values())
    for e in ENGINES:
        reference = reviewers["v034"][e]
        passed = passed and not reference["score"]["failed"]
        for v in builds.keys() - {"v034"}:
            run = reviewers[v][e]
            if retest and v == "known":
                first = json.loads((ROOT / "comparison/results/v035.json").read_bytes())
                lost = sorted({pair for name in ("v034", "v035")
                               for pair in lost_support(first["reviewer"][name][e]["rows"],
                                                        run["rows"], "v035", trial.V035)})
            elif v in ("known", "older"):
                before = previous["disclosed"]["final"][e]["rows"]
                lost = lost_support(before, run["rows"], "v034", trial.V034)
            else:
                lost = lost_support(reference["rows"], run["rows"], suite_for(v, retest), builds["v035"])
            run["lost_support"] = lost
            passed = passed and not lost and run["score"]["passed"]
    return dict(reviewer=reviewers, consistency=agreement, review_passed=passed,
                release_pins={**builds["v035"], **KEYS[suite_for("v035", retest)]}, inference_sha256=hashes,
                native_sha256=previous["native_sha256"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    stage = parser.add_mutually_exclusive_group()
    stage.add_argument("--retest", action="store_true")
    stage.add_argument("--final", dest="retest", action="store_const", const="final")
    commands = parser.add_subparsers(dest="command", required=True)
    batch = commands.add_parser("collect")
    batch.add_argument("engine", choices=ENGINES)
    batch.add_argument("version", choices=RETEST)
    batch.add_argument("first", type=int, choices=(0,3,6,9))
    batch.add_argument("--send-synthetic", action="store_true", required=True)
    commands.add_parser("review")
    commands.add_parser("report")
    args = parser.parse_args()
    if args.command == "collect":
        collect(args)
    else:
        result = report(args.retest)
        if args.command == "report":
            nav = navigation_report.qualification(
                [OUT / f"nav-{n}-{e}.log" for n in range(1, 5) for e in ENGINES])
            if any(r["baseline"] != "v034" or r["workers"] != 8 for r in nav["rounds"]):
                raise ValueError("Wrong navigation comparison")
            if args.retest == "final":
                # Recompute in a clean interpreter. report() has installed the control modules.
                replay = subprocess.check_output(
                    [sys.executable, "-B", ROOT / "comparison/v035_replay.py"], timeout=60)
                if replay != (ROOT / "comparison/results/v035-replay.json").read_bytes():
                    raise ValueError("Regression report does not match replay")
                result["regression_passed"] = json.loads(replay)["passed"]
            result.update(navigation=nav, hashes=nav["rounds"][0]["hashes"],
                          qualified=nav["passed"] and result["review_passed"]
                          and result.get("regression_passed", True))
        print(json.dumps(result, indent=1, allow_nan=False))
