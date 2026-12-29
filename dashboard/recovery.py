"""Verified whole-workspace snapshots. No paths come from the browser."""
from contextlib import ExitStack
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import uuid

import planning
import knowledge
import evaluation
import checkpoints


SNAPSHOT = re.compile(r"[0-9]{8}T[0-9]{12}Z-[0-9a-f]{64}")
SETTING = re.compile(r"(?:pack-[a-zA-Z0-9_-]{1,64}|routes|planning|knowledge|experiments|revision-[0-9a-f]{64})\.json")
TASK = re.compile(r"[a-zA-Z0-9_-]{1,64}\.json")
LIMIT = 64 * 1024 * 1024


def require(test, message="Invalid backup. Check the entire copy before restoring."):
    if not test:
        raise ValueError(message)


def directory(path, create=False):
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    try:
        mode = path.lstat().st_mode
    except FileNotFoundError:
        return False
    require(stat.S_ISDIR(mode) and mode & 0o077 == 0,
            "Use a real private backup directory with owner-only permissions.")
    if create:
        # Also cover retries after a failed directory sync, or a concurrent mkdir.
        sync_dir(path.parent)
    return True


def regular(path, limit=LIMIT):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_size <= limit and info.st_nlink == 1,
            "Expected regular files inside the workspace and backup.")
    return info.st_size


def sync_dir(folder):
    fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write(path, raw):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_EXCL | os.O_CREAT | os.O_NOFOLLOW,
                           0o600), "wb") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())


def settings(folder):
    if not directory(folder):
        return
    total = 0
    for path in folder.iterdir():
        require(SETTING.fullmatch(path.name),
                "An unexpected dashboard file needs review before backup.")
        total += regular(path, {"planning": planning.MAX_FILE, "knowledge": knowledge.LIMIT,
                                "experiments": evaluation.MAX_FILE}.get(path.stem, 512 * 1024))
        require(total <= LIMIT, "The saved dashboard settings exceed the backup limit.")
        if path.name.startswith("revision-"):
            require(path.stem[9:] == hashlib.sha256(path.read_bytes()).hexdigest(),
                    "An archived skill has changed. Check your settings.")
        yield path


def copy_settings(source, target):
    if directory(source):
        target.mkdir(mode=0o700)
        for path in settings(source):
            write(target / path.name, path.read_bytes())
        sync_dir(target)
        sync_dir(target.parent)


def manifest(root):
    """Enumerate real files. A saved manifest never supplies a path to open."""
    require(directory(root))
    entries = []
    size = 0
    count = 0
    for path in root.iterdir():
        if path.name == ".dashboard":
            continue
        if path.name in (".manifest", ".lock"):
            regular(path, 3 * 1024 * 1024 if path.name == ".manifest" else 0)
            continue
        if TASK.fullmatch(path.name):
            count += 1
        else:
            require(path.name in (".inventory", ".envelopes"))
        entries.append(path)
    entries.extend(settings(root / ".dashboard"))
    require(count <= checkpoints.MAX_TASKS and len(entries) - count <= 4096, "Too many files in this backup.")
    hashes = {}
    for path in entries:
        size += regular(path)
        require(size <= LIMIT, "The workspace exceeds the 64 MiB backup limit.")
        # Keep the package compatible with Python 3.10 and limit memory per file.
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            while chunk := stream.read(128 * 1024):
                digest.update(chunk)
        hashes[str(path.relative_to(root))] = digest.hexdigest()
    require(".inventory" in hashes)
    raw = json.dumps(dict(version=1, files=hashes, tasks=count, size=size),
                     sort_keys=True, separators=(",", ":")).encode()
    return raw, count, size


def verify_files(root):
    raw, count, size = manifest(root)
    require((root / ".manifest").is_file() and raw == (root / ".manifest").read_bytes()
            and root.name.endswith("-" + hashlib.sha256(raw).hexdigest()),
            "Backup contents changed. Restore a different complete copy.")
    return count, size


def references(folder, lengths):
    plans = planning.load(folder)
    book = knowledge.load(folder)
    evaluation.load(folder)
    issues = []
    for name, plan in plans["plan"].items():
        if name not in lengths:
            issues.append(f"Plan owner {name} is missing.")
        for dep in plan["depends"]:
            if dep not in lengths:
                issues.append(f"Task {name} needs missing task {dep}.")
        if name in lengths and any(s.get("origin", {}).get("revision", 0) > lengths[name]
                                   for s in plan["steps"]):
            issues.append(f"Plan for {name} refers to a later revision.")
    for item in plans["template"].values():
        if item["source"] not in lengths:
            issues.append(f'Template source {item["source"]} is missing.')
    for fact in book["facts"]:
        if fact["task"] and lengths.get(fact["task"], -1) < fact["event"]:
            issues.append(f'Fact {fact["id"]} refers to missing work on {fact["task"]}.')
    return issues


def lengths(root):
    return {path.stem: len(json.loads(path.read_bytes())["history"])
            for path in root.iterdir() if TASK.fullmatch(path.name) and regular(path)}


def validate_settings(root, defaults):
    defaults(root)
    return references(root / ".dashboard", lengths(root))


def comparison(center, result, lock):
    """Compare two validated, disposable native projections without replaying live files."""
    saved = checkpoints.snapshot(type(center)(result, center.backend), lock)
    changes = []

    def settings_index(folder):
        return {p.name: hashlib.sha256(p.read_bytes()).digest() for p in settings(folder)}

    with checkpoints.projection(center, lock) as (current, staged):
        def extends(name):
            # Compare unredacted event values locally, including original terms and
            # enrollment. A summary omits evidence and cannot establish continuity.
            a, b = [json.loads((root / (name + ".json")).read_bytes())
                    for root in (result, staged)]
            prefix, events = a.pop("history"), b.pop("history")
            return a == b and events[:len(prefix)] == prefix

        preview = checkpoints.grouped(saved, current, extends)
        source = settings_index(result / ".dashboard")
        with lock(center.store) as config:
            active = settings_index(config)
        for prefix, label in (("knowledge.", "Project facts"), ("experiments.", "Experiment records"),
                              ("pack-", "Skill templates"), ("revision-", "Archived skills"),
                              ("routes.", "Model choices"), ("planning.", "Plans, templates or views")):
            if any(source.get(k) != active.get(k) for k in source.keys() | active.keys()
                   if k.startswith(prefix)):
                changes.append(label + " differ.")
        for row in preview["rows"]:
            name = row["name"]
            if row["status"] == "added":
                changes.append(f"{name} appears only in the live workspace.")
            elif row["status"] == "missing":
                changes.append(f"{name} appears only in the backup.")
            elif row["status"] != "unchanged":
                changes.append(f"{name} changed. Backup {row['before']}. Live {row['after']}.")
        if preview["ledgerChanged"]:
            changes.append("Shared budget membership, limits or commitments differ.")
    return changes, preview


BATCH_THRESHOLD = 512
BATCH_SIZE = 96


def copy_native(source, dest):
    """Write a fresh private stage, flush every descriptor, then verify exact bytes."""
    require(directory(source))
    dest.mkdir(mode=0o700)
    paths = list(source.iterdir())
    require(len(paths) <= checkpoints.MAX_TASKS + 3)
    total = 0
    for offset in range(0, len(paths), BATCH_SIZE):
        batch = paths[offset:offset+BATCH_SIZE]
        with ExitStack() as stack:
            outputs = []
            for path in batch:
                require(TASK.fullmatch(path.name) or path.name in (".inventory", ".lock", ".envelopes"))
                total += regular(path)
                require(total <= LIMIT)
                flags = os.O_EXCL | os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW
                out = stack.enter_context(os.fdopen(os.open(dest / path.name, flags, 0o600), "wb"))
                with path.open("rb") as src:
                    while piece := src.read(131072):
                        out.write(piece)
                out.flush()
                outputs.append(out)
            # Files in one batch can share the same filesystem journal commit.
            for out in outputs:
                os.fsync(out.fileno())
        for path in batch:
            with path.open("rb") as original, (dest / path.name).open("rb") as copy:
                while True:
                    piece = original.read(131072)
                    require(piece == copy.read(131072), "Backup byte check failed.")
                    if not piece:
                        break
    sync_dir(dest)


def native_copy(center, dest, count, source=None):
    """Only the native CLI builds and replays the inventory. Never publish the RAM copy."""
    args = ("backup",) if source is None else ("restore", source)
    if count >= BATCH_THRESHOLD:
        try:
            info = os.statvfs("/dev/shm")
            # Leave headroom for filesystem blocks, tmp files and other processes.
            if info.f_bavail * info.f_frsize >= 3 * LIMIT and info.f_favail > count + 16:
                scratch = tempfile.TemporaryDirectory(dir="/dev/shm", prefix="center-private-")
            else:
                scratch = None
        except OSError:
            scratch = None
        if scratch:
            with scratch as private:
                transient = Path(private) / "workspace"
                center.run(*args, transient)
                copy_native(transient, dest)
            return
    center.run(*args, dest)


def capture(center, lock, defaults, snapshots):
    directory(snapshots, create=True)
    # The CLI obtains the native lock. Reacquire it afterwards and compare every
    # native inode, timestamp and size before reading the settings under lock.
    before = center.fingerprint()
    with tempfile.TemporaryDirectory(dir=snapshots, prefix=".capture-") as stage:
        source = Path(stage) / "workspace"
        native_copy(center, source, len(before))
        with lock(center.store) as config:
            require(before == center.fingerprint(), "The workspace changed during backup. Try again.")
            copy_settings(config, source / ".dashboard")
        issues = validate_settings(source, defaults)
        raw, count, size = manifest(source)
        write(source / ".manifest", raw)
        sync_dir(source)
        name = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ-") + hashlib.sha256(raw).hexdigest()
        dest = snapshots / name
        require(not os.path.lexists(dest), "Choose a fresh backup and try again.")
        source.rename(dest)
        sync_dir(snapshots)
        return dict(id=name, path=str(dest), tasks=count, size=size, issues=issues)


def recover(center, defaults, source, restore, problem, inspection, lock):
    """Both verify and restore replay the native inventory in a new staging directory."""
    count, size = verify_files(source)
    parent = center.store / ".recovered" if restore else source.parent
    directory(parent, create=True)
    with tempfile.TemporaryDirectory(dir=parent, prefix=".verify-") as stage:
        result = Path(stage) / "workspace"
        native_copy(center, result, count, source)
        copy_settings(source / ".dashboard", result / ".dashboard")
        issues = validate_settings(result, defaults)
        verify_files(source)
        if not restore:
            try:
                changes, preview = comparison(center, result, lock)
            except (problem, OSError, ValueError, RecursionError, KeyError):
                preview = None
                changes = ["Live comparison unavailable. Recheck the active workspace separately."]
            return dict(id=source.name, path=str(source), tasks=count, size=size, issues=issues,
                        changes=changes, preview=preview)
        require(not issues or inspection, "Incomplete workspace. Confirm an inspection copy first.")
        dest = parent / (source.name[:21] + "-" + uuid.uuid4().hex)
        require(not os.path.lexists(dest), "The recovery location already exists. Try again.")
        result.rename(dest)
        sync_dir(parent)
        return dict(id=source.name, path=str(dest), tasks=count, size=size, issues=issues)


def status(center, lock, defaults, snapshots, problem):
    issues = []
    names = []
    if directory(snapshots):
        names = sorted((path.name for path in snapshots.iterdir()
                        if SNAPSHOT.fullmatch(path.name)), reverse=True)
    try:
        before = center.fingerprint()
        code, report = center.run("doctor", accept=(0, 1))
        if ".envelopes" in before:
            try:
                for row in center.query("envelope-status", "--json")["members"]:
                    if row["status"] == "legacy":
                        warning = f'{row["group"]} is read-only. Migrate a verified copy before editing.'
                        if warning not in issues:
                            issues.append(warning)
                    elif row["status"] != "ok":
                        issues.append(f'{row["group"]} / {row["id"]} · {row["status"]}. '
                                      f'Expected revision {row["expected"]}, found {row["found"]}.')
            except problem:
                issues.append("Unable to reconcile shared budgets. Check a complete backup.")
        defaults(center.store)
        with lock(center.store) as config:
            size = sum(info[-1] for info in before.values())
            size += sum(regular(path) for path in settings(config))
            if code == 0:
                issues.extend(references(config, lengths(center.store)))
            require(before == center.fingerprint())
        healthy = not issues and code == 0 and report.rstrip().endswith("OK")
        tasks = sum(1 for name in before if TASK.fullmatch(name))
        warnings = sum(line.startswith("REVIEW ") for line in report.splitlines())
    except (problem, ValueError, OSError, RecursionError):
        healthy = False
        tasks = size = warnings = None
    return dict(issues=issues, workspace=str(center.store.resolve()), demo=center.demo, healthy=healthy, tasks=tasks,
                size=size, warnings=warnings, copies=names)


def dispatch(center, data, lock, defaults, problem):
    command = data.get("action")
    snapshots = center.store / ".snapshots"
    try:
        fields = {"op", "action"}
        require(data.get("op") == "recovery" and command in (
            "status", "backup", "verify", "restore", "checkpoint", "compare"),
                "Choose an available recovery action.")
        if command in ("backup", "restore"):
            fields.add("confirm")
            require(data.get("confirm") is True, "Review and confirm this operation first.")
        if command in ("verify", "restore"):
            fields.add("id")
        if command == "restore" and data.get("inspection") is True:
            fields.add("inspection")
        if command == "compare":
            fields.add("checkpoint")
        require(data.keys() == fields, "Unexpected recovery fields.")
        if command == "checkpoint":
            return checkpoints.download(center, lock)
        if command == "compare":
            return checkpoints.compare(center, lock, data["checkpoint"])
        if command == "status":
            return status(center, lock, defaults, snapshots, problem)
        if command == "backup":
            return capture(center, lock, defaults, snapshots)
        name = data["id"]
        require(isinstance(name, str) and SNAPSHOT.fullmatch(name)
                and directory(snapshots) and directory(snapshots / name),
                "Choose a backup from this workspace.")
        return recover(center, defaults, snapshots / name, command == "restore", problem, data.get("inspection") is True, lock)
    except (ValueError, RecursionError) as exc:
        raise problem(str(exc) if isinstance(exc, ValueError) and type(exc) is ValueError
                      else "Unreadable backup. Choose a complete copy.", 409) from exc
