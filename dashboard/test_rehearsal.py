"""An operator switches engines during a delivery and recovers a disputed result."""
import json
from pathlib import Path
import tempfile
import unittest

from server import Center, HERE


class Rehearsal(unittest.TestCase):
    def test_delivery_and_recovery(self):
        for first, second in [('blood', 'rust'), ('rust', 'blood')]:
            with self.subTest(first=first), tempfile.TemporaryDirectory() as root:
                self.rehearse(Path(root) / 'work', first, second)

    def rehearse(self, store, first, second):
        def example(name):
            return json.loads((HERE.parent / 'examples' / (name + '.json')).read_bytes())

        c = Center(store, first)
        spec = example('required-tests')
        spec.update(budget_cents=100, allowed_tools=example('task')['allowed_tools'])
        for name in ('brief', 'sibling'):
            c.dispatch(dict(op='new', spec=dict(spec, id=name), skills=[example('skill')]))
        c.run('envelope', 'week', '50', 'brief', 'sibling')
        c.run('request', 'brief', 'briefing', 'coding', 'draft', 'write', 'report', '50', accept=(2,))
        c.run('approve', 'brief', '1', 'Reviewed')
        c.run('settle', 'brief', '1', '50')

        c = Center(store, second)
        c.run('proof', 'brief', 'source', 'notes', 'Interview', 'Notebook', 'private', 'A quiet launch.')
        c.run('proof', 'brief', 'quote', '4', 'quiet launch', 'Line 1')
        c.run('proof', 'brief', 'check', 'task.1', '5', 'quote', 'unique')
        c.run('proof', 'brief', 'artifact', 'draft', 'r1', 'Brief', 'brief.md', 'A quiet launch.')
        c.run('proof', 'brief', 'check', 'skill.1.1', '7', 'max_words', '49')
        c.run('verify', 'brief', '--strict')
        c.run('outcome', 'brief', 'shipped', '450', '60', '4', 'First')
        c.run('observe', 'brief', 'ship', '1000', '100', '60', '0', '5', 'Correction')
        c.run('proof', 'brief', 'flag', 'skill.1.1', '7', 'Editor', 'Missing context')
        c.run('proof', 'brief', 'artifact', 'draft', 'r2', 'Brief', 'brief.md', 'A quiet launch in May.')
        backup = c.dispatch(dict(op='recovery', action='backup', confirm=True))

        (store / 'brief.json').rename(store / '.interrupted')
        c = Center(store, first)
        self.assertFalse(c.dispatch(dict(op='recovery', action='status'))['healthy'])
        restored = c.dispatch(dict(op='recovery', action='restore', id=backup['id'], confirm=True))
        self.assertFalse((store / 'brief.json').exists())
        c = Center(restored['path'], first)
        self.assertIn('net $8.50/hr', c.run('show', 'brief')[1])
        tasks = c.query('summary', '--json')['tasks']
        self.assertEqual({t['spec']['id']: t['available'] for t in tasks}, {'brief':'0', 'sibling':'0'})
        report = c.query('verify', 'brief', '--strict', '--json', accept=(3,))
        self.assertEqual(report['criteria'][1]['status'], 'stale_artifact')
        self.assertEqual(report['objections'][0]['event'], '11')
        c.run('proof', 'brief', 'resolve_flag', '11', 'Editor', 'Context added')
        c.run('verify', 'brief', '--strict', accept=(3,))
        c.run('proof', 'brief', 'check', 'skill.1.1', '12', 'max_words', '49')
        Center(c.store, second).run('verify', 'brief', '--strict')


if __name__ == '__main__':
    unittest.main()
