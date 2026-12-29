"""Exercise both writers, cross-read after every revision, and compare packet bytes."""

from pathlib import Path
import json
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BINS = [Path(arg).resolve() for arg in sys.argv[1:]] or [
    ROOT / "target/release/center-blood",
    ROOT / "target/release/center",
]
PRIVATE = "NEVER_SHARE_437"
FILES = ("SPEC.md", "EVIDENCE.md", "ACCEPTANCE.md")


def scenario(root, writer):
    task = json.loads((ROOT / "examples/task.json").read_text())
    skill = json.loads((ROOT / "examples/skill.json").read_text())
    task["goal"] = task["routes"]["coding"] = task["acceptance"][0] = PRIVATE
    skill["tests"] = [PRIVATE]
    other = dict(skill, name=PRIVATE)
    for name, data in zip(("task", "skill", "other"), (task, skill, other)):
        (root / name).write_text(json.dumps(data))
    path = root / "data/brief.json"

    def call(binary, *args, code=0):
        p = subprocess.run([binary, *args], cwd=root, timeout=15, text=True,
                           env={"CENTER_DIR": str(path.parent), "LC_ALL": "C.UTF-8"},
                           capture_output=True)
        assert p.returncode == code, (binary, args, p.returncode, p.stdout, p.stderr)
        return p.stdout

    def read(*args, code=0):
        before = path.read_bytes()
        outputs = [call(b, *args, code=code) for b in BINS]
        assert path.read_bytes() == before and len(set(outputs)) == 1, outputs
        return outputs[0]

    def proof(*args):
        return call(writer, "proof", "brief", *args)

    def verify(*expected, ready=False):
        report = json.loads(read("verify", "brief", "--json", "--strict", code=0 if ready else 3))
        assert [r["status"] for r in report["criteria"]] == list(expected), report
        return report

    call(writer, "new", "task", "skill", "other")
    verify("missing", "missing", "missing")
    proof("source", PRIVATE, PRIVATE, PRIVATE, "private", "aaa")
    proof("quote", "1", "aa", PRIVATE)
    proof("check", "task.1", "2", "quote", "unique")
    verify("ambiguous_quote", "missing", "missing")
    proof("source", PRIVATE, PRIVATE, PRIVATE, "private", "no match")
    verify("stale_source", "missing", "missing")
    proof("quote", "4", "aa", PRIVATE)
    proof("check", "task.1", "5", "quote", "unique")
    verify("missing_quote", "missing", "missing")
    proof("source", PRIVATE, PRIVATE, PRIVATE, "public", "xéy é " + PRIVATE)
    proof("quote", "7", "é", PRIVATE, "x", "y")
    proof("check", "task.1", "8", "quote", "unique")
    proof("artifact", PRIVATE, "r1", PRIVATE, PRIVATE, "# Draft " + PRIVATE)
    proof("check", "skill.1.1", "10", "max_words", "3", PRIVATE)
    verify("checked", "checked", "missing")
    proof("check", "skill.2.1", "10", "heading", "Draft")
    verify("checked", "checked", "checked", ready=True)
    proof("check", "skill.1.1", "10", "reported", "fail", PRIVATE)
    conflict = verify("checked", "conflict", "checked")
    assert conflict["criteria"][1]["conflict"] == "11"
    proof("correct", "13", PRIVATE)
    verify("checked", "checked", "checked", ready=True)
    proof("artifact", PRIVATE, "r2", PRIVATE, PRIVATE, '{"head":"value"}')
    verify("checked", "stale_artifact", "stale_artifact")
    proof("check", "skill.1.1", "15", "json_field", "head")
    proof("check", "skill.2.1", "15", "reported", "pass", PRIVATE)
    verify("checked", "checked", "reported")
    proof("waive", "skill.2.1", "15", PRIVATE)
    assert verify("checked", "checked", "waived")["readiness"] == "waived"
    proof("claim", PRIVATE, "7", "8", "15")
    proof("decision", PRIVATE, PRIVATE, PRIVATE, PRIVATE, "19", "16")
    for args in [("check", "task.1", "15", "exec", "touch marker"),
                 ("artifact", PRIVATE, "r1", PRIVATE, PRIVATE, "reused"),
                 ("claim", PRIVATE, "0"), ("correct", "21", "future"),
                 ("source", "x", "x", "x", "private", "x" * 8193),
                 ("quote", "15", "x", "bad type"), ("claim", "bad\ntext", "15")]:
        read("proof", "brief", *args, code=1)
    assert not (root / "marker").exists()
    call(writer, "request", "brief", "briefing", "coding", "draft", "write", PRIVATE, "75", code=2)
    call(writer, "approve", "brief", "21", PRIVATE)
    call(writer, "request", "brief", "briefing", "coding", "draft", "write", PRIVATE, "20", code=2)
    pending = read("packet", "brief", "--preview", "--shareable")
    assert PRIVATE not in pending and "Review request #23" in pending and "Hold #21 75 cents" in pending
    call(writer, "reject", "brief", "23", PRIVATE)
    call(writer, "settle", "brief", "21", "43")
    call(writer, "outcome", "brief", "shipped", "0", "1", "0", PRIVATE)
    assert verify("checked", "checked", "waived")["shipment"] == "shipped"
    for profile in ("--shareable", "--private"):
        opts = [profile, "--since", "20", "--deterministic"]
        preview = read("handoff", "brief", "--preview", *opts)
        assert "revision #26" in preview and "free 57" in preview and "Since event #20" in preview
        assert " @ " not in preview and "    + #21" in preview and "    + #20" not in preview
        assert (PRIVATE in preview) == (profile == "--private")
        if profile == "--shareable":
            assert "removed" in preview and "briefing" not in preview and "é" not in preview
        for i, binary in enumerate(BINS):
            dest = root / f"out-{i}{profile}"
            call(binary, "handoff", "brief", dest, *opts)
            assert sorted(p.name for p in dest.iterdir()) == sorted(FILES)
            assert "".join(f"--- {f} ---\n" + (dest / f).read_text() for f in FILES) == preview
            call(binary, "handoff", "brief", dest, *opts, code=1)
    read("handoff", "brief", "--preview", "--since", "27", code=1)
    read("handoff", "brief", "--preview", "--private", "--shareable", code=1)
    proof("artifact", PRIVATE, "r3", PRIVATE, PRIVATE, '{"a":"one","\\u0061":"two"}')
    proof("check", "skill.1.1", "27", "json_field", "a")
    verify("checked", "failed", "stale_artifact")
    # An older check on a different target must never conceal a stale one.
    proof("check", "task.1", "27", "contains", "one")
    proof("artifact", PRIVATE, "r4", PRIVATE, PRIVATE, "new content")
    verify("stale_artifact", "stale_artifact", "stale_artifact")
    proof("correct", "29", "withdraw the second target")
    verify("checked", "stale_artifact", "stale_artifact")
    data = json.loads(path.read_text())
    data["history"][1]["action"]["args"][0] = "7"
    path.write_text(json.dumps(data))
    read("verify", "brief", code=1)


def revisions(root, writers):
    """A report about B must not restore A's check after B changes."""
    path = root / "state/brief.json"

    def call(binary, *args, code=0):
        out = subprocess.run([binary, *args], cwd=root, timeout=10, text=True,
                             env={"CENTER_DIR": str(path.parent), "LC_ALL": "C.UTF-8"},
                             capture_output=True)
        assert out.returncode == code, (binary, args, out.stdout, out.stderr)
        return out.stdout

    call(writers[0], "new", ROOT / "examples/task.json", ROOT / "examples/skill.json")
    event = 0

    def proof(*args):
        nonlocal event
        call(writers[event % len(writers)], "proof", "brief", *args)
        event += 1

    def expect(status, need, ref):
        ready = need == "ready"
        saved = path.read_bytes()
        for binary in BINS:
            report = json.loads(call(binary, "verify", "brief", "--strict", "--json",
                                     code=0 if ready else 3))
            check = report["criteria"][1]
            assert (check["status"], check["event"]) == (status, str(ref)), report
            if status == "conflict":
                assert check["conflict"] == "9"
            rows = json.loads(call(binary, "inbox", "--json"))["rows"]
            assert [r["need"] for r in rows] == [need], rows
            packet = call(binary, "handoff", "brief", "--preview", "--shareable")
            acceptance = packet.split("--- ACCEPTANCE.md ---")[1]
            assert f"skill.1.1 [{status}] #{ref}" in acceptance, acceptance
            assert ("Readiness verified" in acceptance) == ready
        assert path.read_bytes() == saved

    proof("source", "notes", "Notes", "sample", "private", "A quiet launch.")
    proof("quote", "1", "quiet launch", "line 1")
    proof("check", "task.1", "2", "quote", "unique")
    proof("artifact", "draftA", "r1", "First", "a.md", "A first version.")
    proof("check", "skill.1.1", "4", "max_words", "49")
    proof("artifact", "draftB", "r1", "Second", "b.md", "The alternative.")
    proof("check", "skill.1.1", "6", "max_words", "49")
    expect("checked", "ready", 7)
    proof("artifact", "draftB", "r2", "Second", "b.md", "word " * 60)
    expect("stale_artifact", "evidence", 7)
    proof("check", "skill.1.1", "8", "reported", "pass", "Reviewed manually")
    expect("stale_artifact", "evidence", 7)
    proof("check", "skill.1.1", "8", "max_words", "49")
    expect("conflict", "failed", 10)
    proof("correct", "10", "Wrong count")
    proof("check", "skill.1.1", "4", "max_words", "49")
    expect("stale_artifact", "evidence", 7)
    proof("artifact", "draftB", "r3", "Second", "b.md", "Shorter.")
    proof("check", "skill.1.1", "13", "max_words", "49")
    expect("checked", "ready", 14)
    # A quote on another source, even one sharing an artifact key, cannot
    # repair a stale artifact. Only a later check from the same family can.
    proof("source", "draftB", "Notes", "sample", "private", "A quiet launch.")
    proof("quote", "15", "quiet launch", "line 1")
    proof("artifact", "draftB", "r4", "Second", "b.md", "Revised.")
    proof("check", "skill.1.1", "16", "quote", "unique")
    expect("stale_artifact", "evidence", 14)
    proof("check", "skill.1.1", "17", "max_words", "49")
    expect("checked", "ready", 19)
    proof("source", "draftB", "Notes", "sample", "private", "Another quiet launch.")
    proof("check", "skill.1.1", "2", "quote", "unique")
    expect("stale_source", "evidence", 18)
    proof("quote", "20", "quiet launch", "line 1")
    proof("check", "skill.1.1", "22", "quote", "unique")
    expect("checked", "ready", 23)
    # Advisory claims remain visible without invalidating selected tests.
    proof("claim", PRIVATE, "22")
    proof("decision", PRIVATE, PRIVATE, PRIVATE, PRIVATE, "24")
    proof("source", "draftB", PRIVATE, PRIVATE, "private", "Latest launch.")
    proof("quote", "26", "Latest", PRIVATE)
    proof("check", "skill.1.1", "27", "quote", "unique")
    for binary in BINS:
        status = json.loads(call(binary, "verify", "brief", "--strict", "--json"))
        assert all(f"#{n} review_support" in status["observations"] for n in (24, 25))
    # A required claim follows only its own selected support.
    proof("critical", PRIVATE, "27")
    proof("decision", PRIVATE, PRIVATE, PRIVATE, PRIVATE, "29")
    proof("source", "draftB", PRIVATE, PRIVATE, "private", "Latest launch.")
    proof("quote", "31", "Latest", PRIVATE)
    proof("check", "skill.1.1", "32", "quote", "unique")
    for binary in BINS:
        status = json.loads(call(binary, "verify", "brief", "--strict", "--json", code=3))
        assert all(row["status"] == "checked" for row in status["criteria"])
        assert "#29 critical_review" in status["observations"]
        assert "#30 review_support" in status["observations"]
        packet = call(binary, "packet", "brief", "--preview", "--shareable")
        assert PRIVATE not in packet and "Required claim needs review | #29" in packet
        call(binary, "proof", "brief", "critical", PRIVATE, "30", code=1)
    proof("critical", PRIVATE, "32")
    proof("correct", "29", PRIVATE)
    for binary in BINS:
        status = json.loads(call(binary, "verify", "brief", "--strict", "--json"))
        assert "#34 critical_current" in status["observations"]
        assert "#30 review_support" in status["observations"]
    # Identical endpoint checks cannot conceal a failure, waiver or dispute.
    proof("check", "task.1", "4", "contains", PRIVATE)
    proof("correct", "36", PRIVATE)
    proof("waive", "task.1", "4", PRIVATE)
    proof("correct", "38", PRIVATE)
    proof("flag", "task.1", "4", PRIVATE, PRIVATE)
    proof("resolve_flag", "40", PRIVATE, PRIVATE)
    proof("check", "task.1", "27", "quote", "unique")
    proof("correct", "42", PRIVATE)
    for profile in ("--private", "--shareable"):
        packets = [call(b, "packet", "brief", "--preview", profile, "--since", "35") for b in BINS]
        assert len(set(packets)) == 1, packets
        assert (PRIVATE in packets[0]) == (profile == "--private")
        delta = packets[0].split("## Check changes since #35")[1]
        for line in ("#36 Check task.1 on #4 via contains | failed", "#37 Check #36 withdrawn",
                     "#38 Waiver task.1 on #4 | waived", "#39 Waiver #38 withdrawn",
                     "#40 Dispute opened on task.1", "#41 Problem #40 resolved",
                     "#42 Check task.1 on #27 via quote | stale_source"):
            assert line in delta, delta


def bindings(root, writers):
    task = json.loads((ROOT / "examples/required-tests.json").read_text())
    rules = task["required_tests"]["tests"]
    path = root / "data/brief.json"
    spec = root / "input"
    pack = ROOT / "examples/skill.json"

    def call(binary, *args, code=0):
        result = subprocess.run([binary, *args], env={"CENTER_DIR": str(path.parent)},
                                cwd=root, text=True, capture_output=True, timeout=15)
        assert result.returncode == code, (binary, args, result)
        return result.stdout

    def both(*args, code=0):
        before = path.read_bytes() if path.exists() else None
        outputs = [call(b, *args, code=code) for b in BINS]
        assert before == (path.read_bytes() if path.exists() else None)
        if code != 1:
            assert len(set(outputs)) == 1, outputs
        return outputs[0]

    for invalid in [
        dict(version=2, tests=rules), dict(version=1, tests=[]),
        dict(version=1, tests=rules * 2), dict(version=1, tests=rules, extra=True),
        *[dict(version=1, tests=[dict(rules[1], **bad)]) for bad in (
            dict(criterion="task.2"), dict(criterion="skill.2.1"), dict(target="../draft"),
            dict(method="reported", expected="pass"), dict(method="shell"), dict(expected=" "),
            dict(expected="01"), dict(expected="18446744073709551616"), dict(extra=True),
            dict(expected="0"), dict(method="heading", expected="é" * 4096),
            dict(method="json_field", expected='"' * 4093))],
        dict(version=1, tests=[list(rules[0].values())]), [1, rules],
    ]:
        spec.write_text(json.dumps(dict(task, required_tests=invalid)))
        both("validate", spec, pack, code=1)
        both("new", spec, pack, code=1)
    task["acceptance"] += ["Title", "Title", "Metadata"]
    rules.extend([
        dict(criterion="task.2", method="heading", expected="Release", target="draft"),
        dict(criterion="task.3", method="contains", expected=" é ", target="draft"),
        dict(criterion="task.4", method="json_field", expected=PRIVATE, target="metadata"),
    ])
    spec.write_text(json.dumps(task))
    both("validate", spec, pack)
    call(writers[0], "new", spec, pack)
    event = 0

    def proof(*args):
        nonlocal event
        call(writers[event % len(writers)], "proof", "brief", *args)
        event += 1

    def verify(status):
        report = json.loads(both("verify", "brief", "--strict", "--json",
                                 code=0 if status == "verified" else 3))
        assert report["readiness"] == status, report
        assert {r["criterion"]: r["required_test"] for r in report["criteria"]} == {
            r["criterion"]: r for r in rules}
        return report["criteria"]

    verify("blocked")
    proof("source", "notes", "Interview", "Local", "private", "A quiet launch today.")
    proof("quote", "1", "quiet launch", "first")
    proof("quote", "1", "today", "first")
    proof("quote", "1", "quiet launch", "first", "A ", " today")
    proof("source", "other", "Interview", "Local", "private", "A quiet launch.")
    proof("quote", "5", "quiet launch", "first")
    proof("artifact", "draft", "r1", "Brief", "draft.md", "# Release é details")
    proof("artifact", "other", "r1", "Brief", "other.md", "Short")
    proof("artifact", "metadata", "r1", "Info", "data", json.dumps({PRIVATE: "x"}))
    for args in [
        ("check", "task.1", "3", "quote", "unique"),
        ("check", "task.1", "4", "quote", "unique"),
        ("check", "task.1", "6", "quote", "unique"),
        ("check", "skill.1.1", "7", "max_words", "50"),
        ("check", "skill.1.1", "7", "contains", "Release"),
        ("check", "skill.1.1", "8", "max_words", "49"),
        ("check", "task.3", "7", "contains", "é"),
        ("check", "skill.1.1", "7", "reported", "pass", "Reviewed"),
        ("waive", "task.1", "7", "wrong type"),
        ("waive", "skill.1.1", "8", "wrong draft"),
    ]:
        both("proof", "brief", *args, code=1)
    proof("check", "task.1", "2", "quote", "unique")
    proof("check", "task.2", "7", "heading", "Release")
    proof("check", "task.3", "7", "contains", " é ")
    proof("check", "task.4", "9", "json_field", PRIVATE)
    proof("waive", "skill.1.1", "7", "Awaiting copy")
    verify("waived")
    proof("check", "skill.1.1", "7", "max_words", "49")
    verify("verified")
    for profile in ["--private", "--shareable"]:
        output = both("handoff", "brief", "--preview", profile)
        assert (PRIVATE in output) == (profile == "--private")
        assert ("metadata" in output) == (profile == "--private")
        assert "Required test json_field" in output
    proof("artifact", "draft", "r2", "Revised", "draft.md", "# Release é" + " word" * 47)
    assert verify("blocked")[-1]["status"] == "stale_artifact"
    proof("check", "skill.1.1", "16", "max_words", "49")
    assert verify("blocked")[-1]["status"] == "failed"
    proof("artifact", "draft", "r3", "Revised", "draft.md", "# Release é" + " word" * 46)
    proof("check", "skill.1.1", "18", "max_words", "49")
    proof("check", "task.2", "18", "heading", "Release")
    proof("check", "task.3", "18", "contains", " é ")
    verify("verified")
    proof("source", "notes", "Update", "Local", "private", "quiet launch quiet launch")
    assert verify("blocked")[0]["status"] == "stale_source"
    proof("quote", "22", "quiet launch", "first")
    proof("check", "task.1", "23", "quote", "unique")
    assert verify("blocked")[0]["status"] == "ambiguous_quote"
    # An incompatible stored action must fail replay even on a superseded draft.
    saved = json.loads(path.read_text())
    saved["history"][14]["action"]["args"][3] = "50"
    path.write_text(json.dumps(saved))
    both("verify", "brief", code=1)


def problems(root, writers):
    """Human objections are independent of mechanical test results."""
    store = root / "state"
    path = store / "brief.json"

    def call(binary, *args, code=0):
        result = subprocess.run([binary, *args], env={"CENTER_DIR": str(store)},
                                cwd=root, text=True, capture_output=True, timeout=15)
        assert result.returncode == code, (binary, args, result)
        return result.stdout

    def both(*args, code=0):
        before = path.read_bytes()
        outputs = [call(b, *args, code=code) for b in BINS]
        assert path.read_bytes() == before
        if code != 1:
            assert len(set(outputs)) == 1, outputs
        return outputs[0]

    def proof(*args):
        n = len(json.loads(path.read_text())["history"])
        call(writers[n % len(writers)], "proof", "brief", *args)

    def verify(open_ids, stale=False):
        blocked = open_ids or stale
        raw = both("verify", "brief", "--strict", "--json", code=3 if blocked else 0)
        assert PRIVATE not in raw
        report = json.loads(raw)
        assert [o["event"] for o in report["objections"] if not o["resolution"]] == open_ids, report
        assert report["criteria"][1]["status"] == ("stale_artifact" if stale else "checked")
        assert report["shipment"] == "shipped"
        for b in BINS:
            summary = call(b, "summary", "--json")
            assert PRIVATE not in summary
            assert json.loads(summary)["tasks"][0]["verify"] == report
            inbox = json.loads(call(b, "inbox", "--json"))["rows"]
            assert [r["need"] for r in inbox] == (["failed"] if blocked else []), inbox
        return report["objections"]

    call(writers[0], "new", ROOT / "examples/required-tests.json", ROOT / "examples/skill.json")
    proof("source", "notes", "Interview", "Notebook", "private", "A quiet launch.")
    proof("quote", "1", "quiet launch", "line 1")
    proof("check", "task.1", "2", "quote", "unique")
    proof("artifact", "draft", "r1", "Brief", "draft.md", "Draft one")
    proof("check", "skill.1.1", "4", "max_words", "49")
    call(writers[0], "outcome", "brief", "shipped", "0", "1", "5", "Delivered")
    verify([])
    call(writers[-1], "evidence", "brief", "test_fail", "draft under 50 words", PRIVATE)
    verify(["7"])
    call(writers[0], "evidence", "brief", "test_pass", "draft under 50 words", "checked")
    verify(["7"])
    for bad in [("flag", "task.1", "4", "Editor", "wrong target"),
                ("flag", "task.9", "4", "Editor", "unknown"),
                ("flag", "task.1", "2", "Editor", "wrong legacy", "8"),
                ("resolve_flag", "9", "Editor", "future"),
                ("resolve_flag", "4", "Editor", "draft"),
                ("resolve_flag", "7", "Editor", " ")]:
        both("proof", "brief", *bad, code=1)
    proof("flag", "skill.1.1", "4", PRIVATE, "Review required", "7")
    assert verify(["9"])[0] == dict(event="9", criterion="skill.1.1", target="4",
                                    source="7", resolution="")
    both("proof", "brief", "resolve_flag", "7", "Editor", "already linked", code=1)
    both("proof", "brief", "flag", "task.1", "2", "Editor", "duplicate", "7", code=1)
    both("proof", "brief", "correct", "9", "cannot withdraw", code=1)
    proof("flag", "task.1", "2", "Editor", PRIVATE)
    proof("waive", "task.1", "2", "exception")
    proof("check", "task.1", "2", "quote", "unique")
    verify(["9", "10"])
    proof("resolve_flag", "10", "Reviewer", PRIVATE)
    assert verify(["9"])[1]["resolution"] == "13"
    both("proof", "brief", "resolve_flag", "10", "Editor", "again", code=1)
    proof("artifact", "draft", "r2", "Brief", "draft.md", "Draft two")
    verify(["9"], stale=True)
    proof("resolve_flag", "9", PRIVATE, "Addressed")
    verify([], stale=True)
    proof("check", "skill.1.1", "14", "max_words", "49")
    verify([])
    call(writers[0], "evidence", "brief", "test_fail", "unmatched label", PRIVATE)
    verify(["17"])
    proof("resolve_flag", "17", "Editor", "Unrelated task")
    verify([])
    for profile in ("--shareable", "--private"):
        packet = both("packet", "brief", "--preview", profile, "--since", "6")
        assert "Problem #9 skill.1.1 on #4 from failure #7 [resolved by #15]" in packet
        assert "skill.1.1 checked #5 -> checked #16" in packet
        assert (PRIVATE in packet) == (profile == "--private")
        assert "#9 Dispute opened on skill.1.1" in packet and "#15 Problem #9 resolved" in packet
    proof("correct", "16", PRIVATE)
    for binary in BINS:
        rows = json.loads(call(binary, "inbox", "--json"))["rows"]
        assert [r["need"] for r in rows] == ["failed"], rows
    packet = both("packet", "brief", "--preview", "--shareable", "--since", "18")
    assert "Readiness verified -> blocked" in packet and "Check #16 withdrawn" in packet
    assert PRIVATE not in packet
    proof("check", "skill.1.1", "14", "max_words", "49")
    verify([])
    proof("waive", "skill.1.1", "14", PRIVATE)
    for binary in BINS:
        rows = json.loads(call(binary, "inbox", "--json"))["rows"]
        assert [r["need"] for r in rows] == ["failed"], rows
    saved = json.loads(path.read_text())
    saved["history"][14]["action"]["args"][0] = "10"
    path.write_text(json.dumps(saved))
    both("verify", "brief", code=1)


for order in (BINS, BINS[::-1]):
    with tempfile.TemporaryDirectory() as stage:
        problems(Path(stage), order)
print("Disputed checks, unresolved reports, stale shipments and handoff differences passed.")


for order in (BINS, BINS[::-1]):
    with tempfile.TemporaryDirectory() as stage:
        bindings(Path(stage), order)
print("Required tests, mixed writers, matching targets, replay and redaction passed.")



for writer in BINS:
    with tempfile.TemporaryDirectory() as stage:
        scenario(Path(stage), writer)
    with tempfile.TemporaryDirectory() as stage:
        revisions(Path(stage), [writer])
if len(BINS) > 1:
    for writers in (BINS, BINS[::-1]):
        with tempfile.TemporaryDirectory() as stage:
            revisions(Path(stage), writers)
print("Evidence replay, readiness and three-file handoff checks passed.")
