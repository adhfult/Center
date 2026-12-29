"""Verified whole-workspace snapshots. No paths come from the browser."""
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


SNAPSHOT = re.compile(r"[0-9]{8}T[0-9]{12}Z-[0-9a-f]{64}")
SETTING = re.compile(r"(?:pack-[a-zA-Z0-9_-]{1,64}|routes|planning|revision-[0-9a-f]{64})\.json")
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
        total += regular(path, planning.MAX_FILE if path.name == "planning.json" else 512 * 1024)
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
            regular(path, 1024 * 1024 if path.name == ".manifest" else 0)
            continue
        if TASK.fullmatch(path.name):
            count += 1
        else:
            require(path.name in (".inventory", ".envelopes"))
        entries.append(path)
    entries.extend(settings(root / ".dashboard"))
    require(len(entries) <= 4096, "Too many files in this backup.")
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


def validate_settings(root, defaults):
    defaults(root)
    planning.load(root / ".dashboard")


def capture(center, lock, defaults, snapshots):
    directory(snapshots, create=True)
    # The CLI obtains the native lock. Reacquire it afterwards and compare every
    # native inode, timestamp and size before reading the settings under lock.
    before = center.fingerprint()
    with tempfile.TemporaryDirectory(dir=snapshots, prefix=".capture-") as stage:
        source = Path(stage) / "workspace"
        center.run("backup", source)
        with lock(center.store) as config:
            require(before == center.fingerprint(), "The workspace changed during backup. Try again.")
            copy_settings(config, source / ".dashboard")
        validate_settings(source, defaults)
        raw, count, size = manifest(source)
        write(source / ".manifest", raw)
        sync_dir(source)
        name = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ-") + hashlib.sha256(raw).hexdigest()
        dest = snapshots / name
        require(not os.path.lexists(dest), "Choose a fresh backup and try again.")
        source.rename(dest)
        sync_dir(snapshots)
        return dict(id=name, path=str(dest), tasks=count, size=size)


def recover(center, defaults, source, restore):
    """Both verify and restore replay the native inventory in a new staging directory."""
    count, size = verify_files(source)
    parent = center.store / ".recovered" if restore else source.parent
    directory(parent, create=True)
    with tempfile.TemporaryDirectory(dir=parent, prefix=".verify-") as stage:
        result = Path(stage) / "workspace"
        center.run("restore", source, result)
        copy_settings(source / ".dashboard", result / ".dashboard")
        validate_settings(result, defaults)
        verify_files(source)
        if not restore:
            return dict(id=source.name, path=str(source), tasks=count, size=size)
        dest = parent / (source.name[:21] + "-" + uuid.uuid4().hex)
        require(not os.path.lexists(dest), "The recovery location already exists. Try again.")
        result.rename(dest)
        sync_dir(parent)
        return dict(id=source.name, path=str(dest), tasks=count, size=size)


def status(center, lock, defaults, snapshots, problem):
    names = []
    if directory(snapshots):
        names = sorted((path.name for path in snapshots.iterdir()
                        if SNAPSHOT.fullmatch(path.name)), reverse=True)
    try:
        before = center.fingerprint()
        code, report = center.run("doctor", accept=(0, 1))
        defaults(center.store)
        with lock(center.store) as config:
            size = sum(info[-1] for info in before.values())
            size += sum(regular(path) for path in settings(config))
            planning.load(config)
            require(before == center.fingerprint())
        healthy = code == 0 and report.rstrip().endswith("OK")
        tasks = sum(1 for name in before if TASK.fullmatch(name))
        warnings = sum(line.startswith("REVIEW ") for line in report.splitlines())
    except (problem, ValueError, OSError, RecursionError):
        healthy = False
        tasks = size = warnings = None
    return dict(workspace=str(center.store.resolve()), demo=center.demo, healthy=healthy, tasks=tasks,
                size=size, warnings=warnings, copies=names)


def dispatch(center, data, lock, defaults, problem):
    command = data.get("action")
    snapshots = center.store / ".snapshots"
    try:
        fields = {"op", "action"}
        require(data.get("op") == "recovery" and command in ("status", "backup", "verify", "restore"),
                "Choose an available recovery action.")
        if command in ("backup", "restore"):
            fields.add("confirm")
            require(data.get("confirm") is True, "Review and confirm this operation first.")
        if command in ("verify", "restore"):
            fields.add("id")
        require(data.keys() == fields, "Unexpected recovery fields.")
        if command == "status":
            return status(center, lock, defaults, snapshots, problem)
        if command == "backup":
            return capture(center, lock, defaults, snapshots)
        name = data["id"]
        require(isinstance(name, str) and SNAPSHOT.fullmatch(name)
                and directory(snapshots) and directory(snapshots / name),
                "Choose a backup from this workspace.")
        return recover(center, defaults, snapshots / name, command == "restore")
    except (ValueError, RecursionError) as exc:
        raise problem(str(exc) if isinstance(exc, ValueError) and type(exc) is ValueError
                      else "Unreadable backup. Choose a complete copy.", 409) from exc
