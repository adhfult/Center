"""Check an extracted release using only disposable tasks and the bundled CLIs."""
from pathlib import Path
from tempfile import TemporaryDirectory

from server import Center, HERE


def verify(condition, message):
    if not condition:
        raise RuntimeError(message)


def exercise(store, first, second):
    a, b = Center(store, first), Center(store, second)
    a.run("new", HERE.parent / "examples/task.json", HERE.parent / "examples/skill.json")
    b.run("envelope", "pilot", "60", "brief")
    a.run("request", "brief", "briefing", "local", "draft", "write", "sample", "40", accept=(2,))
    original = b.dispatch(dict(op="recovery", action="backup", confirm=True))
    b.run("approve", "brief", "1", "Checked")
    a.run("settle", "brief", "1", "37")
    # A fresh process must see the settled amount. A request one cent over
    # the remaining shared limit must be denied, including after restore.
    b.run("request", "brief", "briefing", "local", "draft", "write", "sample", "24", accept=(3,))
    latest = a.dispatch(dict(op="recovery", action="backup", confirm=True))
    checkpoint = b.dispatch(dict(op="recovery", action="checkpoint"))
    earlier = a.dispatch(dict(op="recovery", action="verify", id=original["id"]))
    change, = earlier["preview"]["rows"]
    verify(change["status"] == "advanced" and change["financial"], "Expected a changed shared commitment")
    for snapshot, current in ((original, False), (latest, True)):
        path = b.dispatch(dict(op="recovery", action="restore", id=snapshot["id"], confirm=True))["path"]
        candidate = Center(path, first)
        candidate.run("doctor")
        report = candidate.dispatch(dict(op="recovery", action="compare", **checkpoint))
        task, = candidate.state()["tasks"]
        row, = report["preview"]["rows"]
        verify(row["status"] == ("unchanged" if current else "conflicting"), "Unexpected recovery group")
        before = candidate.fingerprint()
        review = dict(op="review", id="brief", revision=len(task["history"]),
                      balance=task["available"], funding=task["funding"], proposal="First. Second.")
        session = candidate.dispatch(dict(review, action="start"))["session"]
        checked = candidate.dispatch(dict(review, session=session, action="manual",
                                          criterion="task.1", ranges=[[0, 6], [7, 14]]))
        verify(checked["findings"][0]["contrary"]["text"] == "Second.", "Review passage mismatch")
        candidate.dispatch(dict(op="review", action="close", session=session))
        verify(candidate.fingerprint() == before, "Review changed task histories")
        actual = (int(task["spent"]), int(task["held"]), int(task["available"]))
        verify(actual == ((37, 0, 23) if current else (0, 0, 60)), "Unexpected restored accounting")
        if current:
            verify(not report["changes"], "New backup differs from independent checkpoint")
            candidate.run("request", "brief", "briefing", "local", "draft", "write", "sample", "24",
                          accept=(3,))
        else:
            verify(any("Possible rollback" in row for row in report["changes"]),
                   "Old backup did not raise a rollback warning")
    print(first, "and", second, "passed approval, budget stop, offline review and both recovery controls.")


if __name__ == "__main__":
    with TemporaryDirectory() as root:
        for first, second in (("blood", "rust"), ("rust", "blood")):
            exercise(Path(root) / first, first, second)
