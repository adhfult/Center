"""Bounded, synthetic dashboard read diagnostics. No operator store required."""
import fcntl
import json
import math
import subprocess
import statistics
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

import demo
from server import Center, safe_cents


def sample(center, count, cold, repeats=20):
    times = []
    with patch.object(center, 'run', wraps=center.run) as run:
        for _ in range(repeats):
            if cold:
                center.generation = None
            start = time.perf_counter()
            state = center.state()
            body = json.dumps(safe_cents(state)).encode()
            times.append((time.perf_counter() - start) * 1000)
            assert len(state['tasks']) == count and not state['inbox']['incomplete']
            assert demo.TASKS[0][-1].encode() not in body
    print(center.backend, count, 'cold' if cold else 'warm', 'calls/read', run.call_count / repeats,
          'bytes', len(body), 'median_ms', round(statistics.median(times), 2),
          'p95_ms', round(sorted(times)[math.ceil(0.95 * repeats)-1], 2), flush=True)


def contention(center, count):
    # Native stdout goes to disk so a pipe buffer cannot prolong a read lock.
    # Sample the observed lock window, without changing the CLIs or live data.
    store = center.store
    with (store / '.lock').open('rb') as lock, tempfile.TemporaryFile() as output:
        with subprocess.Popen([center.binary, 'summary', '--json'], stdout=output,
                              env={'CENTER_DIR':str(store)}) as reader:
            deadline = time.monotonic() + 25
            start = None
            writer = None
            while reader.poll() is None and time.monotonic() < deadline:
                try:
                    fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
                    fcntl.flock(lock, fcntl.LOCK_UN)
                except BlockingIOError:
                    if start is None:
                        start = time.perf_counter()
                        writer = subprocess.Popen(
                            [center.binary, 'evidence', 'checkout-a11y', 'decision', 'fixture', 'concurrent'],
                            stdout=subprocess.DEVNULL, env={'CENTER_DIR':str(store)})
                time.sleep(0.0005)
            if reader.poll() is None:
                reader.kill()
            assert reader.wait(timeout=5) == 0
            end = time.perf_counter()
            if writer is None:
                print(center.backend, count, 'lock window too short to sample')
                return
            with writer:
                assert writer.wait(timeout=25) == 0
            output.seek(0)
            captured = json.load(output)
            task = next(t for t in captured['tasks'] if t['spec']['id']=='checkout-a11y')
            assert len(center.query('inspect','checkout-a11y')['history']) == len(task['history'])+1
            print(center.backend, count, 'observed contention through reader exit, ms',
                  round((end-start)*1000,2), flush=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as root:
        store = Path(root)
        demo.seed(store, Center(store).binary)
        template = json.loads((store / 'checkout-a11y.json').read_bytes())
        for start, count in [(15, 15), (15, 100), (100, 1000)]:
            for index in range(start, count):
                task = template['spec']['id'] = f'copy-{index}'
                (store / (task + '.json')).write_text(json.dumps(template))
            for backend in ('blood', 'rust'):
                center = Center(store, backend)
                for cold in [True, False]:
                    sample(center, count, cold)
            for backend in ('blood','rust'):
                contention(Center(store,backend),count)
