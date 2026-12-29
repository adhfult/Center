"""Portable, inert comparison records for native task histories and funding."""
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import stat
import tempfile


MAX_TASKS = 10_000
LIMIT = 6 * 1024 * 1024  # Bounded canonical checkpoint, including long IDs and cents.
ID = re.compile(r"[a-zA-Z0-9_-]{1,64}")
DIGEST = re.compile(r"[a-f0-9]{64}")
DATE = "%Y-%m-%dT%H:%M:%SZ"
AMOUNTS = ("spent", "loss", "held", "available")
INVALID = "Invalid checkpoint. Choose an original Center checkpoint from trusted storage."
INCOMPLETE = "Native records are incomplete or need recovery. Pause approvals and check the workspace."


def check(ok, message=INVALID):
    if not ok:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def encode_record(record):
    # The checksum catches accidental changes. Trust comes from separate custody.
    return encode(dict(record, checksum=digest(encode(record).encode())))


def validate(record):
    check(type(record) is dict and record.keys() == {"format", "captured", "tasks", "ledger"})
    check(record["format"] == "center-checkpoint-v1")
    check(type(record["captured"]) is str)
    check(datetime.strptime(record["captured"], DATE).strftime(DATE) == record["captured"])
    check(record["ledger"] is None or
          isinstance(record["ledger"], str) and DIGEST.fullmatch(record["ledger"]))
    tasks = record["tasks"]
    check(type(tasks) is dict and len(tasks) <= MAX_TASKS)
    groups = {}
    for name, row in tasks.items():
        check(ID.fullmatch(name) and type(row) is dict and
              row.keys() == {"revision", "sha256", "funding", "group", "cap", *AMOUNTS})
        check(type(row["revision"]) is int and 0 <= row["revision"] <= 32 * 1024 * 1024)
        for key in ("sha256", "funding"):
            check(type(row[key]) is str and DIGEST.fullmatch(row[key]))
        for key in ("cap", *AMOUNTS):
            value = row[key]
            check(type(value) is str and re.fullmatch(r"0|[1-9][0-9]{0,19}", value)
                  and int(value) < 2**64)
        group = row["group"]
        if group is not None:
            check(type(group) is str and ID.fullmatch(group) and record["ledger"])
            check(groups.setdefault(group, row["cap"]) == row["cap"])


def parse(raw):
    try:
        check(type(raw) is str and raw.isascii() and 0 < len(raw) <= LIMIT)
        record = json.loads(raw)
        check(type(record) is dict)
        record.pop("checksum", None)
        validate(record)
        # Exact canonical bytes also reject repeated keys and noncanonical numbers.
        check(raw == encode_record(record) and record["tasks"])
        return record
    except (ValueError, RecursionError, OverflowError) as exc:
        raise ValueError(INVALID) from exc


@contextmanager
def projection(center, lock):
    # Native reads may finish interrupted transactions. Only replay a locked copy,
    # rejecting any redo or concurrent changes before returning its projection.
    changed = "The workspace changed during comparison. Check it again."
    with tempfile.TemporaryDirectory() as folder:
        staged = type(center)(Path(folder), center.backend)
        hashes = {}
        with lock(center.store):
            before = center.fingerprint()
            captured = datetime.now(timezone.utc).strftime(DATE)
            for name in before:
                path = center.store / name
                info = path.lstat()
                check((name == ".envelopes" or name.endswith(".json") and ID.fullmatch(path.stem))
                      and stat.S_ISREG(info.st_mode) and info.st_nlink == 1, INCOMPLETE)
                raw = path.read_bytes()
                hashes[name] = digest(raw)
                (staged.store / name).write_bytes(raw)
        copied = staged.fingerprint()
        report = staged.query("summary", "--json")
        check(copied == staged.fingerprint() and report.get("version") == 1
              and report["inbox"]["incomplete"] is False, INCOMPLETE)
        ledger = hashes.pop(".envelopes", None)
        groups = {member: g for g in report["groups"] for member in g["members"]}
        rows = {}
        for task in report["tasks"]:
            name = task["spec"]["id"]
            key = name + ".json"
            check(key in hashes, INCOMPLETE)
            group = groups.get(name, {})
            rows[name] = dict(revision=len(task["history"]), sha256=hashes.pop(key),
                              funding=task["funding"], group=group.get("name"),
                              cap=str(group.get("cap", task["spec"]["budget_cents"])),
                              **{k: task[k] for k in AMOUNTS})
        check(not hashes and groups.keys() <= rows.keys(), INCOMPLETE)
        record = dict(format="center-checkpoint-v1", captured=captured, tasks=rows, ledger=ledger)
        validate(record)
        yield record, staged.store
        with lock(center.store):
            check(before == center.fingerprint(), changed)


def snapshot(center, lock):
    with projection(center, lock) as (record, _):
        return record


def download(center, lock):
    record = snapshot(center, lock)
    check(record["tasks"], "An empty workspace cannot provide a checkpoint. Check the workspace first.")
    raw = encode_record(record)
    check(len(raw) <= LIMIT,
          "Checkpoint exceeds the download limit. Keep a complete independent backup.")
    return dict(checkpoint=raw)


def describe(row):
    group = row["group"]
    budget = f"shared {group}" if group else "individual"
    return (f'revision {row["revision"]}, {row["spent"]}¢ authorized spend, {row["loss"]}¢ loss, '
            f'{row["held"]}¢ held, {row["available"]}¢ available, {budget} cap {row["cap"]}¢')


def grouped(saved, current, extends=None):
    """No paths, excerpts or events leave the adapter. Checkpoints lack full history."""
    old, new = saved["tasks"], current["tasks"]
    rows = []
    for name in sorted(old.keys() | new.keys()):
        a, b = old.get(name), new.get(name)
        if a == b:
            rows.append(dict(name=name, status="unchanged"))
            continue
        if not a:
            status = "added"
        elif not b:
            status = "missing"
        elif b["revision"] > a["revision"]:
            if extends is None:
                status = "unverified"
            else:
                status = "advanced" if extends(name) else "conflicting"
        elif a["sha256"] == b["sha256"] and a["revision"] == b["revision"]:
            status = "funding"
        else:
            status = "conflicting"
        shared = any(row and row["group"] is not None for row in (a, b))
        financial = (not a or not b or shared and a["funding"] != b["funding"]
                     or any(a[k] != b[k] for k in ("group", "cap", *AMOUNTS)))
        rows.append(dict(name=name, status=status, shared=shared, financial=financial,
                         before=describe(a) if a else None, after=describe(b) if b else None))
    # Stable order within priority groups, including task IDs on unchanged rows.
    rows.sort(key=lambda row: (row["status"] == "unchanged", not row.get("financial"),
                               not row.get("shared"), row["name"]))
    return dict(rows=rows, ledgerChanged=saved["ledger"] != current["ledger"])


def compare(center, lock, raw):
    saved = parse(raw)
    current = snapshot(center, lock)
    changes = []
    if current["ledger"] != saved["ledger"]:
        changes.append("Shared budget ledger changed. Check membership, limits and member commitments.")
    old, new = saved["tasks"], current["tasks"]
    for name in sorted(old.keys() | new.keys()):
        if name not in new:
            changes.append(f"{name} is missing. Checkpoint had {describe(old[name])}.")
        elif name not in old:
            changes.append(f"{name} appears only in the workspace. Current {describe(new[name])}.")
        elif old[name] != new[name]:
            a, b = old[name], new[name]
            reasons = []
            if b["revision"] < a["revision"]:
                reasons.append("Possible rollback")
            elif b["revision"] > a["revision"]:
                reasons.append("More events, continuity unverified")
            elif b["sha256"] != a["sha256"]:
                reasons.append("Different contents at the same revision")
            if (a["group"] or b["group"]) and a["funding"] != b["funding"]:
                reasons.append("Shared funding changed")
            reasons.append("Checkpoint " + describe(a))
            reasons.append("Current " + describe(b))
            changes.append(name + " · " + ". ".join(reasons) + ".")
    return dict(captured=saved["captured"], checked=current["captured"], changes=changes,
                previous=len(old), current=len(new), preview=grouped(saved, current))
