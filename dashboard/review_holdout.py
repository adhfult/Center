"""Local-only critique evaluation. Inference never opens the answer key."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

from server import Center, HERE, Problem, advisor, unique

ROOT = HERE.parent / "comparison"
PINS = {
    "review_cases.json": "70ed882b06c8ba5df0b7046072eee700d62d0275f8c88a26cd63c00bf4c823a9",
    "review_key.json": "db1d350814f717550ad53eb9d928847685027252136c05f11cf121c94ea08c65",
    "advisor.py": "d131a9529a18bc682b97337a4e95612cffa797fb8c02982bc4c6fd588a393d2d",
}
INDEPENDENT = {
    "independent_cases.json": "5f532ae68700aa4d47869b780686a9fc3d317572e70faf43a929c98232e01174",
    "independent_labels.json": "a59ed55fb50d67a64a52137b007c8192fd3635b51e2cd4f7dfcf2d34ceb48951",
    "advisor.py": "9e19fb7ca831238cfcfe91ae35b0223d56378347de65db770e1416ce0417786b"
}
FRESH = {
    "fresh_cases.json": "f1c2e6ba48598ac9cf32216419e6c08af790f6a024f24ec9dc1e1567a98da130",
    "fresh_labels.json": "22e932da4be79824b62b9d0142c85616b67871df0fdee21f675c8212571d90d7",
    "advisor.py": "6b584b71520550df31f82495c6c195d91b8ad6aca88ed830c727fb968de91162"
}
V03 = {
    "v03_cases.json": "e250c46844b9053e53f0852b9dc775a69ca54492b181705b999601d65acf49d4",
    "v03_labels.json": "22e8babfef3b29847cefcc35c7cb4e88d6ef6dfc78973fa2a3928b419c385c6b",
    "v03_conflicts.json": "067d8c5e50ac13887ee8bc303ff89bf6ce11f5beb3ceae83b5d765e184e7bbfc",
    "advisor.py": "3471482465a6f5cd8242c826067a32112b0df6dfe77eaabb84e2f13120ae87e2",
    "countercheck.py": "85454a5b0bf32fef61ca5c5bc130d26e12067b9ec8bf89a77658cbd6caadc6b4"
}
# Same first opinion. The release also fixes early cancellation and the offline scanner.
V03_RELEASE = dict(V03, **{"countercheck.py": "46310ef1677b06bbe34e129b1795d4ce35647e8254ea2a332e32b8e95b567d40",
                           "advisor.py": "3f0b3b15505351c9fcc33ab8a6641b147c9318274581181e000eafa5c350c7de"})
V031 = {'v031_cases.json': 'b98646507d877910b93a2213560c0dd1a2aa6bb4fd1231fbb37d7605a8e7e922',
        'v031_labels.json': 'b3d43c82e8d4328de6e490d3d52bd16de52a0d8993a3fa6e4e157af43091d4ca',
        'v031_conflicts.json': '76c536e6411bff3f2ffadd7cbed2d624c74ff7e6c0df3cf3d1f2b9c524d7fc4e',
        'advisor.py': '39f9aa986494ec9b7a0bbd23f339072e24b1384d4c798c3df4afa97fe77b9ac9',
        'countercheck.py': 'a5ad3e9e4374ea307f90fe2464ea4561f1bdd59ec39c67d855c89e9987367cf1',
        'reviews.py': '4009f6fcadefc29296620e0e6bf8cb253f39ca9eea1c10f47e3c407236962006'}
V031_REFERENCE = {**V031, "countercheck.py": V03_RELEASE["countercheck.py"], "advisor.py": V03_RELEASE["advisor.py"],
                  "reviews.py":"f543fc35809f499bde63c9b2c043932810432859faeb083275140bb45859e05b"}
V031_RELEASE = {**V031, **{'advisor.py': 'f9ff66ecdcc001b5702becbc99d212326d588d512bae9b9f8c526fd7909b7559', 'countercheck.py': 'dbb4545900d50b644aeae834c0cbc0576fc95a72a814d0c2ddcd1cc334222fd4'}}
V032 = {
    "v032_cases.json": "85b25e97b1fc5b2f6bd25d33dc9744a330187f7a70cdafd07ad72c203f049be3",
    "v032_labels.json": "c35ce3ce42f91da25a6386fa359238e8d29f5bde5a955e5d3ef91448d1c6daac",
    "advisor.py": "a0cf16ed17f41f5775af43b9a4409882f0582c5b9b2bd29ea1fd9246dd91e256",
    "countercheck.py": "208ac0e79955158390ceeff8890450b7f9dbf04771eed396556d711aa258d99b",
    "reviews.py": "4009f6fcadefc29296620e0e6bf8cb253f39ca9eea1c10f47e3c407236962006",
}
MODULES = ("advisor.py", "countercheck.py", "reviews.py")
V032_REFERENCE = {**V032, **{k: V031_RELEASE[k] for k in MODULES}}
V032_RELEASE = {**V032, **{'advisor.py': 'ba7fff60a32a2628033b1aded47d307bdffa2ae419211af85911307939b2b8c8', 'countercheck.py': 'b9a975a8cfecd70467973740263ba6674fe518697660fb78d343a2b1f2d7bb33'}}
V032_RELEASE_KNOWN = {**V031_RELEASE, **{k: V032_RELEASE[k] for k in MODULES}}
V032_KNOWN = {**V031_RELEASE, **{k: V032[k] for k in MODULES}}
V033 = {
    "v033_cases.json": "e29812223d72e0e13c8272004128f08c77a291e0a02d0d5e3ab9787aae541b4e",
    "v033_labels.json": "6e69f14b1e28bb833427cc216cb89aad3b0cf3e3fcf27101d420dfe24471738a",
    "advisor.py": "0366a3198d9c146c24221f26b6cdbaacdb29cecba33b46a0ee45b61d2e3a9f13",
    "countercheck.py": "8b48d5a990c9fce23139a47c955f1b679c88dc0ef41d7080f8c523deb93388ba",
    "reviews.py": "4009f6fcadefc29296620e0e6bf8cb253f39ca9eea1c10f47e3c407236962006",
}
V033_PROMPT = {**V033, "advisor.py": "e10eaaa46b2625a596ae0e46525b1a16c961f617dc75af5864d06dd0c474e98e"}
V033_RELEASE = {**V033, "advisor.py": "839d3200735158f28669c12e8ad2195b18c343902ec1d3afdad5e500efb90b54"}
V033_REFERENCE = {**V033, **{k: V032_RELEASE[k] for k in MODULES}}
V033_KNOWN = {**V032_RELEASE, **{k: V033[k] for k in MODULES}}
V033_REGRESSION = {**V032_RELEASE, **{k: V033_RELEASE[k] for k in MODULES}}
V033_OLDER = {**V031_RELEASE, **{k: V033_RELEASE[k] for k in MODULES}}
V034 = {
    "v034_cases.json": "959a169c9f88f94605a4ca256a8e213f9989c4205fa147107ea939b3ca07f8f9",
    "v034_labels.json": "d1b4d0232bac987ae98c51f97a889cfdb4f76b0e5a64f551c80765ac705cfb3a",
    "advisor.py": "5bcc0cf7bfeff8ad5308561d7a632148103266cccdffe958b86c71eb909854c5",
    "countercheck.py": "20412d21117db72538a577a59285aeae43823a420514bf72afc3baa8f13f0fe4",
    "reviews.py": "4009f6fcadefc29296620e0e6bf8cb253f39ca9eea1c10f47e3c407236962006",
}
V034_REFERENCE = {**V034, **{k: V033_RELEASE[k] for k in MODULES}}
V034_KNOWN = {**V033, **{k: V034[k] for k in MODULES}}
V034_RELEASE = {**V034,
    "advisor.py": "3ec48d5bedbcf7a6d6e2d5f7b76610ec7684eb30aa3b40929888ef8ecc8d803d",
    "countercheck.py": "ed8b27c9d079e015245e60c57f2af1824fc8ee6500a354accd7407f7674781c6",
}
V034_REGRESSION = {**V033, **{k: V034_RELEASE[k] for k in MODULES}}
V035 = {
    "v035_cases.json": "d856049e7f50fb10c0a8f1a7754790434d3799b3b119e3d908e53df058b2efc1",
    "v035_labels.json": "bf8177c97ae209c8b12ba1b694f4a66854694c0ca7a84a440f988356281af4f4",
    "advisor.py": "ccbdcf16ac24f5d132b448d9ef7f85b2f40e06836a9868d383a55bd2949403cc",
    "countercheck.py": "2602a6ad33bc03ea47a0b0ef7888b19d3a7200750362047545cfe18c68ce0ee7",
    "reviews.py": V034_RELEASE["reviews.py"],
}
V035_REFERENCE = {**V035, **{k: V034_RELEASE[k] for k in MODULES}}
V035_KNOWN = {**V034, **{k: V035[k] for k in MODULES}}
V035B = {
    "v035b_cases.json": "ce38e4f403468d242db68561a7d1f201a7a26ccbf783c4dee39a4b301c41b64a",
    "v035b_labels.json": "4ea81a787ab68ffa745a3f39ccd90a4953e1901272719278b5ad78d9febb4282",
    "advisor.py": "bda4a2975258857e77c50b64860d82bc9497da11db1655c239d2cf3802fa4c15",
    "countercheck.py": "7d1abdda7f355a2a38a93685e771abf7b6254fe811c82dd82a58f860dc1404e4",
    "reviews.py": V034_RELEASE["reviews.py"],
}
V035B_REFERENCE = {**V035B, **{k: V034_RELEASE[k] for k in MODULES}}
V035B_KNOWN = {**V035, **{k: V035B[k] for k in MODULES}}
V035B_REGRESSION = {**V034, **{k: V035B[k] for k in MODULES}}
V035C = {
    "v035c_cases.json": "a8ef99ae79dc3376621001ed149b2256daf57b79bc6c6d824151b4cb44c53f58",
    "v035c_labels.json": "d6395adbbfb2a8b585238c4bea8702f6226fc453907f3b7cac73adb2e0a29fdd",
    "advisor.py": "1f36f666aea1b5cfc33c3e656ee4cd38567a1d88903458f4cfe1c8696482cef0",
    "countercheck.py": "e73c7ce0aa1c709c17055bfcca69dc0769f55059d8f686f0b59d82e94749de67",
    "reviews.py": V034_RELEASE["reviews.py"],
}
V035C_REFERENCE = {**V035C, **{k: V034_RELEASE[k] for k in MODULES}}
V035_RELEASE = {**V035C, "advisor.py": "8a0e755b51c73010e96f2bc9f157e9ff472f3d6dc8f1a43fe707593434c3347e",
                "countercheck.py": "feca01b979e5ad249ed06383d95a27e8a4988b4abcaa498df6bb1b4b869c8289"}
V034_OLDER = {**V031_RELEASE, **{k: V034_RELEASE[k] for k in MODULES}}
V035_OLDER = {**V031_RELEASE, **{k: V035_RELEASE[k] for k in MODULES}}
IDS = ["task.1", "task.2", "skill.1.1"]


def pinned(path, pins=PINS):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != pins[path.name]:
        raise ValueError(f"Changed holdout input {path.name}. Register a new trial.")
    return data


def collect(engine, alias, port, first, end, reference=False, initial=False, fresh=False,
            first032=False):
    if first032:
        pins = V032 if fresh else V032_KNOWN
        root = HERE.parent / "target/baseline-v032-first"
    elif fresh:
        pins = V032_REFERENCE if reference else V032_RELEASE
        root = HERE.parent / "target/baseline-v031-release" if reference else HERE
    elif reference or initial:
        pins = V031_REFERENCE if reference else V031
        root = HERE.parent / ("target/baseline-v03" if reference else "target/baseline-v031")
    else:
        pins, root = V035_OLDER, HERE
    collect_batch(engine, alias, port, first, end, pins, root, "v032" if fresh else "v031")


def cited_lines(context, reply):
    """Retain only passage positions, never the model transcript or workspace."""
    lines = []
    for key in IDS:
        if reply is None or reply["ratings"][key] != "addressed":
            lines.append(None)
            continue
        excerpt = reply["excerpts"].get(key)
        hits = [int(i) for i, part in context["proposal"].items() if part.strip() == excerpt]
        # A positive without one exact passage must fail evidence grading.
        lines.append(hits[0] if len(hits) == 1 else 0)
    return lines


def collect_batch(engine, alias, port, first, end, pins, root, suite, *, diagnostic=None):
    size, seed = {"v031": (6, 301), "v032": (12, 302), "v033": (12, 303), "v034": (12, 304), "v035": (12, 305), "v035b": (12, 306), "v035c": (12, 307)}[suite]
    if not 0 <= first < end <= size:
        raise ValueError("Invalid batch")
    if Path(advisor.__file__).resolve() != root / "advisor.py":
        raise ValueError("Use the registered reviewer for this trial.")
    for name in MODULES:
        pinned(root / name, pins)
    cases = json.loads(pinned(ROOT / f"{suite}_cases.json", pins))
    import random
    order = list(range(size))
    random.Random(seed).shuffle(order)
    spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_bytes())
                  for name in ("task", "skill")]
    with TemporaryDirectory() as folder:
        c = Center(folder, engine, reviewer=advisor.Advisor(alias, port))
        for i in order[first:end]:
            proposal, one, two, three = cases[i]
            name = f"probe{i}"
            c.intake("new", dict(spec=dict(spec, id=name, acceptance=[one, two]),
                                 skills=[dict(pack, tests=[three])]))
            t = next(t for t in c.state()["tasks"] if t["spec"]["id"] == name)
            data = dict(id=name, revision=0, funding=t["funding"], balance=t["available"], proposal=proposal)
            before = c.fingerprint()
            data.update(op="review")
            data.update(session=c.dispatch(dict(data, action="start"))["session"])
            ticket = c.dispatch(dict(data, action="preview", mode="critique", ids=IDS))
            assert ticket["context"] == c.dispatch(dict(data, op="critiquePreview"))
            assert ticket["context"]["criteria"] == dict(zip(IDS, [one, two, three]))
            start = time.monotonic()
            try:
                reply = c.reviews.run(dict(data, **ticket, confirm=True))
                answers = [reply["ratings"][k] for k in IDS]
                error = None
            except Problem as exc:
                answers, error = None, exc.status
            assert before == c.fingerprint()
            row = dict(engine=engine, case=i, answers=answers, error=error,
                       ms=round((time.monotonic()-start)*1000), model=alias, pins=pins)
            if suite in ("v033", "v034", "v035", "v035b", "v035c"):
                row["passages"] = cited_lines(ticket["context"], reply if error is None else None)
            if diagnostic is not None:
                row["diagnostic"] = diagnostic() if error is None else None
            print(json.dumps(row), flush=True)


def probe(engine, alias, port):
    """Known regression only. Require two independently located passages or report no finding."""
    for name in ("advisor.py", "countercheck.py"):
        pinned(HERE / name, V035_RELEASE)
    proposal, one, two, three = json.loads(pinned(ROOT / "fresh_cases.json", FRESH))[1]
    spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_bytes())
                  for name in ("task", "skill")]
    with TemporaryDirectory() as folder:
        c = Center(folder, engine, reviewer=advisor.Advisor(alias, port))
        c.intake("new", dict(spec=dict(spec, id="carton", acceptance=[one, two]),
                             skills=[dict(pack, tests=[three])]))
        t = c.state()["tasks"][0]
        before = c.fingerprint()
        data = dict(op="review", id="carton", revision=0, funding=t["funding"],
                    balance=t["available"], proposal=proposal)
        data.update(session=c.dispatch(dict(data, action="start"))["session"])
        ticket = c.dispatch(dict(data, action="preview", mode="challenge", ids=["task.2"]))
        start = time.monotonic()
        try:
            result = c.reviews.run(dict(data, **ticket, confirm=True))["findings"]
        except Problem as exc:
            result = dict(error=exc.status)
        assert c.fingerprint() == before
        print(json.dumps(dict(engine=engine, findings=result, ms=round((time.monotonic()-start)*1000))))


def score(rows):
    pins = rows[0].get("pins") if rows and isinstance(rows[0], dict) else None
    fresh = pins in (V032, V032_REFERENCE, V032_RELEASE, V033, V033_REFERENCE, V033_KNOWN, V033_RELEASE, V033_PROMPT, V033_REGRESSION, V034, V034_REFERENCE, V034_KNOWN, V034_RELEASE, V034_REGRESSION, V035_REFERENCE, V035, V035_KNOWN,
                     V035B, V035B_REFERENCE, V035B_KNOWN, V035B_REGRESSION, V035C, V035C_REFERENCE, V035_RELEASE)
    if fresh:
        if pins in (V035C, V035C_REFERENCE, V035_RELEASE):
            suite = "v035c"
        elif pins in (V035B, V035B_REFERENCE):
            suite = "v035b"
        elif pins in (V035, V035_REFERENCE, V035B_KNOWN):
            suite = "v035"
        elif pins in (V034, V034_REFERENCE, V034_RELEASE, V035_KNOWN, V035B_REGRESSION):
            suite = "v034"
        elif pins in (V033, V033_REFERENCE, V033_RELEASE, V033_PROMPT, V034_KNOWN, V034_REGRESSION):
            suite = "v033"
        else:
            suite = "v032"
        key = json.loads(pinned(ROOT / f"{suite}_labels.json", pins))
        pinned(ROOT / f"{suite}_cases.json", pins)
    elif rows and isinstance(rows[0], dict) and rows[0].get("pins") in (V031, V031_REFERENCE, V031_RELEASE, V032_KNOWN, V032_RELEASE_KNOWN, V033_OLDER, V034_OLDER, V035_OLDER):
        pins = rows[0]["pins"]
        key = json.loads(pinned(ROOT / "v031_labels.json", pins))
        pinned(ROOT / "v031_cases.json", pins)
    elif rows and isinstance(rows[0], dict) and rows[0].get("pins") in (V03, V03_RELEASE):
        pins = rows[0]["pins"]
        key = json.loads(pinned(ROOT / "v03_labels.json", pins))
        pinned(ROOT / "v03_cases.json", pins)
    elif rows and isinstance(rows[0], dict) and rows[0].get("pins") == FRESH:
        pins = FRESH
        key = json.loads(pinned(ROOT / "fresh_labels.json", pins))
        pinned(ROOT / "fresh_cases.json", pins)
    elif rows and isinstance(rows[0], dict) and rows[0].get("pins") == INDEPENDENT:
        pins = INDEPENDENT
        key = json.loads(pinned(ROOT / "independent_labels.json", pins))
        pinned(ROOT / "independent_cases.json", pins)
    else:
        pins = PINS
        key = json.loads(pinned(ROOT / "review_key.json"))
        pinned(ROOT / "review_cases.json")
    if len(key) != (12 if fresh else 6) or any(len(row) != 3 or set(row) - set("amu") for row in key):
        raise ValueError("Invalid reference labels")
    if fresh and any(sum(row.count(c) for row in key) != 12 for c in "amu"):
        raise ValueError("Expected a balanced 36-requirement trial")
    fields = {"engine", "model", "case", "answers", "error", "ms", "pins"}
    for row in rows:
        if (type(row) is not dict or row.keys() != fields
                or type(row["case"]) is not int or type(row["ms"]) is not int or row["ms"] < 0
                or row["engine"] not in ("blood", "rust")
                or type(row["model"]) is not str or not row["model"].strip()):
            raise ValueError("Invalid trial identity or duration")
    if (len(rows) != len(key) or {r["case"] for r in rows} != set(range(len(key)))
            or len({r["engine"] for r in rows}) != 1 or len({r["model"] for r in rows}) != 1):
        raise ValueError("Require one independent complete run per engine and model")
    exact = positive = false = unclear = failed = missed = unanswered = 0
    for row in rows:
        if row["pins"] != pins:
            raise ValueError("Mismatched contract")
        expected = key[row["case"]]
        if row["answers"] is None and type(row["error"]) is int and 400 <= row["error"] < 600:
            failed += len(expected)
            unanswered += expected.count("a")
            continue
        answers = row["answers"]
        if (row["error"] is not None or type(answers) is not list or len(answers) != len(expected)
                or any(a not in advisor.RATINGS for a in answers)):
            raise ValueError("Incomplete or invalid response")
        for y, a in zip(expected, answers):
            exact += a[0] == y
            positive += a == "addressed"
            false += a == "addressed" and y != "a"
            missed += a != "addressed" and y == "a"
            unclear += a == "unclear"
    total = sum(map(len, key))
    return dict(engine=rows[0]["engine"], model=rows[0]["model"], total=total,
                answered=total-failed, unanswered_positive=unanswered,
                exact=exact, failed=failed, unclear=unclear,
                addressed=positive, false_positive=false, missed_positive=missed,
                negative_or_partial=total-sum(s.count("a") for s in key),
                passed=failed == false == 0 and exact * 5 >= total * 4 and positive > 0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=["blood", "rust", "score"])
    parser.add_argument("logs", nargs="*", type=Path)
    parser.add_argument("--port", type=int)
    parser.add_argument("--alias")
    parser.add_argument("--first", type=int, default=0)
    parser.add_argument("--end", type=int, default=6)
    parser.add_argument("--send-synthetic", action="store_true")
    parser.add_argument("--carton-probe", action="store_true")
    args = parser.parse_args()
    if args.engine == "score":
        print(json.dumps(score([json.loads(line, object_pairs_hook=unique) for path in args.logs for line in path.read_text().splitlines()])))
    elif (args.send_synthetic and args.alias and args.port and 0 < args.port < 65536
          and 0 <= args.first < args.end <= 6):
        if args.carton_probe:
            probe(args.engine, args.alias, args.port)
        else:
            collect(args.engine, args.alias, args.port, args.first, args.end)
    else:
        parser.error("Use --alias, --port and --send-synthetic for an explicit loopback evaluation")
