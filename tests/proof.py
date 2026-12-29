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
