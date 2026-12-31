"""Exercise the performance gate without relying on machine speed or Chrome."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import navigation_report


class NavigationReport(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        local = patch.object(navigation_report, 'ROOT', root)
        local.start()
        self.addCleanup(local.stop)
        (root / 'dashboard/public').mkdir(parents=True)
        (root / 'comparison/results').mkdir(parents=True)
        hashes, old = {}, {}
        for asset in ('app.js', 'app.css'):
            name = 'dashboard/public/' + asset
            (root / name).write_bytes(b'current')
            hashes['current/' + asset] = hashlib.sha256(b'current').hexdigest()
            hashes['baseline/' + asset] = old[name] = hashlib.sha256(b'prior').hexdigest()
        (root / 'comparison/results/software.json').write_text(json.dumps({'sha256': old}))
        self.logs = {}
        for engine in ('blood', 'rust'):
            rows = [dict(backend=engine, hashes=hashes, chrome='fixture')]
            for i in range(10):
                prior = i % 2 == (0 if engine == 'blood' else 1)
                for activity in (False, True):
                    rows.append(dict(backend=engine, block=i, activity=activity,
                                     version='baseline' if prior else 'current',
                                     cpus='0-3', busy=99,
                                     observations=[[650 if prior else 100, 50, 40, 8, 4, 2]
                                                   for _ in range(10)]))
            self.logs[root / engine] = rows
        self.open_rust = self.logs[root / 'rust'][2]
        (root / 'comparison/results/navigation.json').write_text(json.dumps({
            'hashes': {'current/' + name: hashes['baseline/' + name]
                       for name in ('app.js', 'app.css')}}))

    def report(self):
        for path, rows in self.logs.items():
            path.write_text(''.join(json.dumps(row) + '\n' for row in rows))
        return navigation_report.summarize(self.logs)

    def test_each_timer_requires_rank_48_under_500(self):
        for timer in (0, 1):
            samples = self.open_rust['observations']
            for index in range(3):
                samples[index][timer] = 500
            self.assertFalse(self.report()['passed'])
            samples[2][timer] = 499.9
            self.assertTrue(self.report()['passed'])

    def test_rejects_light_load_and_missing_samples(self):
        self.open_rust['busy'] = 88
        self.assertFalse(self.report()['passed'])
        self.open_rust['observations'].pop()
        with self.assertRaisesRegex(ValueError, 'Invalid sample'):
            self.report()

    def test_stress_round_checks_order_and_refuses_mixed_logs(self):
        blood, rust = self.logs.values()
        blood[0]['round'] = 1
        rust[0]['round'] = 1
        self.assertEqual(self.report()['baseline'], '5b29865')
        blood[0]['round'] = 2
        with self.assertRaisesRegex(ValueError, 'Build or browser changed'):
            self.report()
        rust[0]['round'] = 2
        with self.assertRaisesRegex(ValueError, 'Unexpected frontend order'):
            self.report()
        for rows in self.logs.values():
            for row in rows[1:]:
                row['version'] = 'current' if row['version'] == 'baseline' else 'baseline'
        self.assertFalse(self.report()['passed'])

    def test_original_load_can_compare_activity_builds(self):
        for rows in self.logs.values():
            rows[0].update(round=0, compareActivity=True)
        report = self.report()
        self.assertEqual(report['baseline'], '5b29865')
        self.assertEqual(report['round'], 0)
        self.assertTrue(report['passed'])

    def test_qualification_requires_approved_activity_assets(self):
        for rows in self.logs.values():
            rows[0].update(round=1, compareActivity=True, qualify=True)
        results = navigation_report.ROOT / 'comparison/results'
        reference = results / 'activity-1.json'
        reference.write_bytes((results / 'navigation.json').read_bytes())
        self.assertEqual(self.report()['baseline'], 'e99402f')
        for rows in self.logs.values():
            rows[0]['round'] = 0
        with self.assertRaisesRegex(ValueError, 'Invalid qualification'):
            self.report()
        for rows in self.logs.values():
            rows[0]['round'] = 1
        reference.write_text(json.dumps({'hashes': {'current/app.js': 'other'}}))
        with self.assertRaisesRegex(ValueError, 'Baseline mismatch'):
            self.report()

    def test_v02_reference(self):
        for rows in self.logs.values():
            rows[0].update(round=1, compareActivity=True, qualify=True, release="521d490")
        results = navigation_report.ROOT / 'comparison/results'
        previous = json.loads((results / 'navigation.json').read_text())
        (results / 'activity-1.json').write_text("{}")
        reference = results / 'response.json'
        reference.write_text(json.dumps({"rounds": [previous]}))
        self.assertEqual(self.report()['baseline'], '521d490')
        previous["hashes"]["current/app.css"] = "other"
        reference.write_text(json.dumps({"rounds": [previous]}))
        with self.assertRaisesRegex(ValueError, 'Baseline mismatch'):
            self.report()

    def test_patch_load_and_traces(self):
        results = navigation_report.ROOT / 'comparison/results'
        for name in ('v02', 'activity-1'):
            (results / f'{name}.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0].update(round=1, compareActivity=True, qualify=True, release='v02', workers=8)
            for row in rows[1:]:
                row['traces'] = [[59, 25] for _ in range(10)]
        self.assertEqual(self.report()['baseline'], 'v02')
        for rows in self.logs.values():
            rows[0]['workers'] = 12
        self.assertEqual(self.report()['workers'], 12)
        (results / 'v021.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v021'
        self.assertEqual(self.report()['baseline'], 'v021')
        (results / 'v022.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v022'
        self.assertEqual(self.report()['baseline'], 'v022')
        (results / 'v03.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v03'
        self.assertEqual(self.report()['baseline'], 'v03')
        (results / 'v031.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v031'
        self.assertEqual(self.report()['baseline'], 'v031')
        (results / 'v032.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v032'
        self.assertEqual(self.report()['baseline'], 'v032')
        (results / 'v033.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v033'
        self.assertEqual(self.report()['baseline'], 'v033')
        (results / 'v034.json').write_bytes((results / 'navigation.json').read_bytes())
        for rows in self.logs.values():
            rows[0]['release'] = 'v034'
            for row in rows[1:]:
                row['schedulerMs'] = [[1, 2, 3, 4, 5, 6] for _ in range(10)]
        self.assertEqual(self.report()['baseline'], 'v034')
        for invalid in (None, -1, True, float('inf')):
            self.open_rust['schedulerMs'][0][1] = invalid
            with self.assertRaisesRegex(ValueError, 'scheduling'):
                self.report()
        self.open_rust['schedulerMs'][0][1] = 0
        self.open_rust['traces'].pop()
        with self.assertRaisesRegex(ValueError, 'traces'):
            self.report()

    def test_four_rounds_reject_reuse_and_preserve_one_miss(self):
        root = navigation_report.ROOT
        results = root / 'comparison/results'
        (results / 'activity-1.json').write_bytes((results / 'navigation.json').read_bytes())
        paths = []
        for i in range(4):
            for path, rows in self.logs.items():
                rows[0].update(round=i % 2 + 1, compareActivity=True, qualify=True)
                for row in rows[1:]:
                    if i:
                        row['version'] = 'current' if row['version'] == 'baseline' else 'baseline'
                    for sample in row['observations']:
                        sample[0] = 100 + i
                rows[1]['busy'] = 89 if i == 1 and path.name == 'blood' else 99
                out = root / f'{path.name}-{i}'
                out.write_text(''.join(json.dumps(row) + '\n' for row in rows))
                paths.append(out)
        report = navigation_report.qualification(paths)
        self.assertEqual([r['passed'] for r in report['rounds']], [True, False, True, True])
        self.assertFalse(report['passed'])
        with self.assertRaisesRegex(ValueError, 'Repeated engine'):
            navigation_report.qualification(paths[:4] * 2)
        with self.assertRaisesRegex(ValueError, 'Repeated engine'):
            navigation_report.qualification(paths, previous=report)
        report["rounds"][0]["chrome"] = "different"
        with self.assertRaisesRegex(ValueError, 'Chrome'):
            navigation_report.qualification(paths, previous=report)
        with self.assertRaisesRegex(ValueError, 'in order'):
            navigation_report.qualification(paths[2:] + paths[:2])

    def test_duplicate_block_cannot_replace_a_slow_one(self):
        rows = next(iter(self.logs.values()))
        rows[1] = rows[3]
        with self.assertRaisesRegex(ValueError, 'duplicate block'):
            self.report()
