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

    def test_duplicate_block_cannot_replace_a_slow_one(self):
        rows = next(iter(self.logs.values()))
        rows[1] = rows[3]
        with self.assertRaisesRegex(ValueError, 'duplicate block'):
            self.report()
