"""Repeatable grouped, mixed and independent summary checks on synthetic stores."""
import ctypes
import fcntl
import hashlib
import json
import os
import struct
from pathlib import Path
import statistics
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
METER = ROOT / 'target/measure'


def count_opens(store, cli):
    # Include close events so identical consecutive opens cannot coalesce.
    libc = ctypes.CDLL(None, use_errno=True)
    fd = libc.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
    if fd < 0:
        raise OSError(ctypes.get_errno(), 'inotify_init1')
    counts = {}
    try:
        if libc.inotify_add_watch(fd, os.fsencode(store), 32 | 16) < 0:
            raise OSError(ctypes.get_errno(), 'inotify_add_watch')
        cli('summary', '--json')
        while True:
            try:
                buf = os.read(fd, 65536)
            except BlockingIOError:
                return counts
            offset = 0
            while offset < len(buf):
                _, mask, _, size = struct.unpack_from('iIII', buf, offset)
                assert not mask & 0x4000, 'inotify queue overflow'
                offset += 16
                name = buf[offset:offset+size].rstrip(b'\0')
                offset += size
                if mask & 32 and name.endswith(b'.json'):
                    counts[name] = counts.get(name, 0) + 1
    finally:
        os.close(fd)


def wait_for_reader(store, binary, env):
    # Observe an occupied lock before timing a waiting writer. Isolate this
    # from process startup and from the separate concurrent mutation check.
    with (store/'.lock').open('rb') as lock:
        for _ in range(4):
            with subprocess.Popen([binary,'summary','--json'], env=env, stdout=subprocess.DEVNULL) as reader:
                deadline = time.monotonic() + 10
                while reader.poll() is None:
                    if time.monotonic() > deadline:
                        reader.kill()
                        raise TimeoutError('reader stalled')
                    try:
                        fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
                    except BlockingIOError:
                        start = time.monotonic_ns()
                        fcntl.flock(lock, fcntl.LOCK_EX)
                        elapsed = time.monotonic_ns() - start
                        fcntl.flock(lock, fcntl.LOCK_UN)
                        assert reader.wait(timeout=10) == 0
                        return elapsed / 1e6
                    fcntl.flock(lock, fcntl.LOCK_UN)
                    time.sleep(.0001)
    raise RuntimeError('reader finished before contention was observed')


def measure(root, binary, n, shared):
    store = root / f'{binary.name}-{n}-{shared}'
    env = {'CENTER_DIR': str(store)}
    def cli(*args):
        return subprocess.check_output([binary, *args], env=env, timeout=20)
    cli('new', ROOT/'examples/task.json', ROOT/'examples/skill.json')
    template = json.loads((store/'brief.json').read_bytes())
    ids = ['brief']
    for i in range(1, n):
        name = template['spec']['id'] = f'id-{i}'
        ids.append(name)
        (store/f'{name}.json').write_text(json.dumps(template))
    if shared:
        cli('envelope', 'week', '50', *ids[:shared])
    view = json.loads(cli('summary', '--json'))
    assert len(view['tasks']) == n and not view['inbox']['incomplete']
    assert {t['spec']['id']:t['available'] for t in view['tasks']} == {
        i:'50' if i in ids[:shared] else '100' for i in ids}
    counts = count_opens(store, cli)
    assert counts == {os.fsencode(i+'.json'): 1 for i in ids}, counts
    samples = []
    for _ in range(5):
        ns, rss, rc = map(int, subprocess.check_output([METER,binary,'summary','--json'],
            timeout=9, env=env).split())
        assert rc == 0
        samples.append((ns/1e6, rss))
    wait = wait_for_reader(store, binary, env)
    start = time.monotonic()
    with subprocess.Popen([binary,'summary','--json'], env=env, stdout=subprocess.DEVNULL) as reader:
        cli('evidence','brief','decision','review','Concurrent reader')
        assert reader.wait(timeout=10)==0
    pair_ms = (time.monotonic()-start)*1000
    assert len(json.loads(cli('inspect','brief'))['history']) == 1
    print(binary.name,n,shared,'median ms',round(statistics.median(x for x,_ in samples),2),
          'peak KiB',max(x for _,x in samples),'opens',sum(counts.values()),
          'lock wait ms',round(wait,2),'writer + reader ms',round(pair_ms,2),flush=True)


if __name__ == '__main__':
    source = hashlib.sha256()
    for pattern in ['src/*.rs', 'blood/*.blood','Cargo.*','examples/task.json','examples/skill.json',
                    'comparison/groups.py','comparison/measure.c']:
        for path in sorted(ROOT.glob(pattern)):
            source.update(str(path.relative_to(ROOT)).encode())
            source.update(hashlib.sha256(path.read_bytes()).digest())
    print('Inputs SHA256',source.hexdigest(), '1 warmup + opens check, 5 timed runs, 1 lock probe')
    for exe in ['rustc', 'blood', os.environ.get('BLOOD_CC','clang')]:
        print(subprocess.check_output([exe,'--version'],timeout=10,text=True).splitlines()[0])
    for name in ['center-blood','center']:
        blob = (ROOT/'target/release'/name).read_bytes()
        print(name, len(blob), hashlib.sha256(blob).hexdigest())
    subprocess.run(['cc','-Wall','-Werror','-O2',ROOT/'comparison/measure.c','-o',METER],
                   check=True,timeout=20)
    with tempfile.TemporaryDirectory() as tmp:
        for engine in ['center-blood','center']:
            for n in [40,120,500]:
                for shared in (0,n//2,n):
                    measure(Path(tmp), ROOT/'target/release'/engine, n, shared)
