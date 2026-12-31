"""Regression only. Recheck frozen choices without asking a model to answer again."""
import argparse
import json

from v033 import lost_support
from v035 import (ENGINES, FINAL, FINAL_TRIAL, FROZEN, KEYS, RETEST, ROOT, decode_trace, evaluate,
                  install, suite_for, trial)


def recheck(module, old, case, row):
    if row["error"] is not None:
        raise ValueError("A missed request cannot be filled by replay")
    payload, reply, result = decode_trace(module, case, row)
    previous = old.schema(payload, wire=True)
    current = module.schema(payload, wire=True)
    if previous != current or old.review_prompt(previous) != module.review_prompt(current):
        raise ValueError("Changed prompt or constrained choices require fresh inference")
    answers = [result["ratings"][k] for k in trial.IDS]
    passages = trial.cited_lines(payload, result)
    for i, verdict in enumerate(answers):
        if verdict == "addressed" and (verdict != row["answers"][i] or passages[i] != row["passages"][i]):
            raise ValueError("Post-checks cannot create support or switch citations")
    return answers, passages


def reference_rows(suite, engine, historical):
    def read(name):
        return json.loads((ROOT / f"comparison/results/{name}.json").read_bytes())

    if suite == "v034":
        return read("v034")["disclosed"]["final"][engine]["rows"]
    if suite == "v035":
        first = read("v035")["reviewer"]
        return first["v034"][engine]["rows"] + first["v035"][engine]["rows"]
    return historical["reviewer"]["v034"][engine]["rows"]


def report(release=False):
    if not release:
        install(FINAL_TRIAL, trial.V035C)
    current = trial.advisor
    if release:
        for name in trial.MODULES:
            trial.pinned(trial.HERE / name, trial.V035_RELEASE)
    results = {}
    runs = [("older", True), ("known", True), ("v035", True)]
    if release:
        runs.append(("v035", "final"))
    for v, stage in runs:
        if stage == "final":
            install(FINAL_TRIAL, trial.V035C)
            source, pins = "v035c", FINAL[v]
        else:
            install(FROZEN, trial.V035B)
            source, pins = "v035b", RETEST[v]
        historical = json.loads((ROOT / f"comparison/results/{source}.json").read_bytes())
        suite = suite_for(v, stage)
        cases = json.loads(trial.pinned(trial.ROOT / f"{suite}_cases.json", pins))
        labels = json.loads(trial.pinned(trial.ROOT / f"{suite}_labels.json", pins))
        evidence = json.loads(trial.pinned(trial.ROOT / f"{suite}_support.json", KEYS[suite]))
        results[suite] = {}
        for engine in ENGINES:
            rows = historical["reviewer"][v][engine]["rows"]
            evaluate(engine, v, rows, trial.advisor, stage)
            answers = []
            exact = positives = unsupported = wrong = 0
            for row in rows:
                i = row["case"]
                decisions, citations = recheck(current, trial.advisor, cases[i], row)
                for j, rating in enumerate(decisions):
                    expected = labels[i][j]
                    exact += rating[0] == expected
                    if rating == "addressed":
                        positives += expected == "a"
                        unsupported += expected != "a"
                        wrong += evidence[i][j] != citations[j]
                answers.append(dict(case=i, answers=decisions, passages=citations))
            # Keep losses relative to the original control even if the frozen
            # model decision had already missed that supported answer.
            before = rows + reference_rows(suite, engine, historical)
            lost = len(lost_support(before, answers, suite, pins))
            results[suite][engine] = dict(exact=exact, supported=positives, unsupported=unsupported,
                                          wrong_citations=wrong, lost=lost, rows=answers,
                                          passed=exact >= 29 and positives > 0 and not (unsupported or wrong or lost))
    outcome = dict(replayed=results, passed=all(pair["blood"] == pair["rust"] and pair["blood"]["passed"]
                                               for pair in results.values()))
    if release:
        outcome.update(release_pins={**trial.V035_RELEASE, **KEYS["v035c"]},
                       hashes=historical["hashes"], native_sha256=historical["native_sha256"],
                       qualified=historical["qualified"] and outcome["passed"])
    return outcome


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--release", action="store_true")
    print(json.dumps(report(parser.parse_args().release), indent=1, allow_nan=False))
