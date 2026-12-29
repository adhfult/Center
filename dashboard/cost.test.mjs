// Run with node dashboard/cost.test.mjs after building both release CLIs.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { basename, resolve } from 'node:path'
import { build } from 'esbuild'

const root = basename(process.cwd()) === 'dashboard' ? resolve('..') : process.cwd()
const { outputFiles } = await build({
  entryPoints: [resolve(import.meta.dirname, 'src/costs.ts')],
  bundle: true, write: false, format: 'esm', platform: 'node',
})
const { attribution, sharedCosts } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

// Exercise the same redaction and integer transport as the dashboard, with
// both engines alternately writing and replaying the same synthetic ledger.
const { stdout } = await promisify(execFile)('python3', ['-B', '-c', String.raw`
import json, sys, tempfile
sys.path.insert(0, 'dashboard')
from server import Center, HERE, safe_cents

spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_text())
              for name in ("task", "skill")]
out = {}
for engine, peer in (("blood", "rust"), ("rust", "blood")):
    with tempfile.TemporaryDirectory() as tmp:
        c, other = Center(tmp, engine), Center(tmp, peer)
        out[engine] = {}

        def snap(name):
            def view(cli):
                state = safe_cents(cli.state())
                return {k:state[k] for k in ("tasks", "groups")}
            before = {p:p.read_bytes() for p in c.store.glob("*.json")}
            before[c.store / ".envelopes"] = (c.store / ".envelopes").read_bytes()
            state = view(c)
            assert state == view(other), name
            assert all(p.read_bytes() == raw for p,raw in before.items()), name
            out[engine][name] = state

        def ask(cli, name, role, cost):
            cli.run("request", name, "briefing", role, "draft", "write",
                    "PRIVATE_TARGET", str(cost), accept=(2,))

        for name in ("brief", "next"):
            c.dispatch(dict(op="new", spec=dict(spec, id=name), skills=[pack]))
        other.run("envelope", "shared", "180", "brief", "next")
        ask(c, "brief", "coding", 80)
        other.run("approve", "brief", "1", "Reviewed")
        c.run("incident", "brief", "1", "130", "PRIVATE_NOTE")
        snap("incident")
        other.run("loss", "brief", "1", "130", "PRIVATE_BILL", "Reviewed")
        snap("loss")
        c.run("refund", "brief", "1", "25", "First credit")
        snap("partial")
        other.run("refund", "brief", "1", "40", "Second credit")
        ask(other, "next", "red_team", 20)
        c.run("approve", "next", "1", "Reviewed")
        ask(other, "next", "local", 10)
        snap("mixed")
        c.run("reject", "next", "3", "Duplicate")
        other.run("settle", "next", "1", "17")
        c.run("evidence", "brief", "decision", "Local", "PRIVATE_DATA")
        ask(other, "next", "triage", 8)
        c.run("approve", "next", "6", "Reviewed")
        other.run("incident", "next", "6", "10", "Check price")
        c.run("resolve", "next", "6", "7", "Corrected")
        other.run("outcome", "next", "shipped", "150", "20", "4", "Done")
        c.run("observe", "next", "ship", "150", "3", "20", "0", "4", "Done")
        other.run("observe", "next", "7d", "200", "9", "20", "7", "4", "Updated")
        large = 9007199254740993
        c.dispatch(dict(op="new", spec=dict(spec, id="large", budget_cents=large), skills=[pack]))
        ask(other, "large", "local", large)
        c.run("approve", "large", "1", "Reviewed")
        other.run("settle", "large", "1", str(large))
        snap("settled")
print(json.dumps(out))
`], { cwd: root, encoding: 'utf8', timeout: 120000 })
const snapshots = JSON.parse(stdout)

for (const [engine, cases] of Object.entries(snapshots)) {
  const { incident, loss, partial, mixed, settled } = cases
  const task = (snapshot, id = 'brief') => snapshot.tasks.find(t => t.spec.id === id)
  for (const s of Object.values(cases)) {
    for (const t of s.tasks) {
      const result = attribution(t)
      assert(result.reconciled, engine + ' ' + t.spec.id)
      assert.deepEqual(result.groups.get('Unattributed'), result.totals)
      assert.doesNotMatch(JSON.stringify(result, (_, v) => typeof v === 'bigint' ? String(v) : v), /PRIVATE_/)
    }
    assert(sharedCosts(s, task(s)).reconciled)
  }
  const disputed = sharedCosts(incident, task(incident))
  assert(disputed.frozen)
  assert.equal(disputed.totals.disputedExcess, 50n)
  assert.equal(disputed.totals.held, 80n)
  assert.equal(disputed.totals.settled, 0n)
  assert.equal(sharedCosts(loss, task(loss)).remaining, 50n)
  assert.equal(attribution(task(partial)).totals.loss, 25n)
  assert.equal(attribution(task(partial)).totals.settled, 80n)
  const open = attribution(task(mixed, 'next'))
  assert.equal(open.direct, undefined)
  assert.equal(open.totals.pending, 1)
  assert.equal(open.totals.unsettled, 1)
  assert.equal(open.totals.held, 20n)
  assert(open.rows.every(row => row.gross === undefined))

  const done = task(settled, 'next')
  const report = attribution(done, new Map([[1, 'Review'], [6, 'Correction']]))
  assert.equal(report.direct, 9n)
  assert.deepEqual(report.rows.map(row => row.id), [1, 6])
  assert.equal(report.groups.get('Review').settled, 17n)
  assert.equal(report.groups.get('Correction').settled, 7n)
  assert.equal(report.groups.get('Unattributed').settled, 0n)
  assert.deepEqual(report.totals, attribution(done).totals)
  const budget = sharedCosts(settled, done)
  assert.equal(budget.totals.credits, 65n)
  assert.equal(budget.totals.loss, 0n)
  assert.equal(budget.totals.settled, 89n)
  assert.equal(budget.remaining, 91n)
  assert.equal(sharedCosts(settled, task(settled, 'large')), undefined)
  assert.equal(attribution(task(settled, 'large')).totals.settled, 9007199254740993n)
  assert(!attribution({ ...done, spent: '99' }).reconciled)
  assert(!sharedCosts({ ...settled, tasks: [done] }, done).reconciled)
  console.log(engine + ' mixed-engine cost attribution passed')
}
