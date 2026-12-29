// Walk forward one day at a time. The predictor sees no outcome or spend on the new task.
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'

const { outputFiles } = await build({
  stdin: { contents: "export {forecast} from './src/Insight'; export {actual} from './src/core'", resolveDir: import.meta.dirname },
  bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', loader: { '.css': 'empty' },
})
const mod = { exports: {} }
runInNewContext(outputFiles[0].text, { module: mod, require: createRequire(import.meta.url),
  document: { querySelector: () => ({content:'test'}) } })
const { forecast, actual } = mod.exports
function settledCost(t) {
  const cents = Number(actual(t))
  assert(Number.isSafeInteger(cents))
  return cents
}
assert.equal(settledCost({spent:'83',loss:'17'}),100)

function evaluate({engine, tasks}) {
  const cases = []
  for (const row of tasks) {
    const start = row.history[0].unix_seconds
    const prior = tasks.filter(t => t.history.at(-1).unix_seconds < start)
    const skill = row.skills[0]
    const history = prior.filter(t => t.skills[0].name === skill.name)
    const costs = history.map(settledCost).sort((a,b) => a-b)
    const n = costs.length
    const baseline = n >= 3 ? Math.round((costs[Math.floor((n-1)/2)]+costs[Math.floor(n/2)])/2) : null
    const estimate = forecast(prior)({skills: [skill], spent:'0', held:'0', loss:'0',
      history:[], verify:{shipment:'unreported',incidents:0}, work:{complete:false}})
    cases.push({task:row.spec.id, scenario:skill.name, actual:settledCost(row), baseline,
      estimate:estimate === undefined ? null : Number(estimate)})
  }
  function stats(rows) {
    const common = rows.filter(r => r.baseline !== null && r.estimate !== null)
    const mae = key => common.length ?
      +(common.reduce((sum,r) => sum + Math.abs(r.actual - r[key]),0)/common.length).toFixed(2) : null
    return {n:rows.length, baselineCoverage:rows.filter(r=>r.baseline!==null).length,
      covered:common.length, baselineMAE:mae('baseline'), versionMAE:mae('estimate')}
  }
  const results = {all:stats(cases)}
  for (const key of new Set(cases.map(r=>r.scenario))) results[key] = stats(cases.filter(r=>r.scenario===key))
  assert.equal(results.unknown.covered,0)
  assert.equal(results.all.covered,30)
  return {engine, results, cases}
}
const runs = execFileSync('python3',['-B','forecast_trial.py'],{cwd:import.meta.dirname,encoding:'utf8',timeout:240000})
  .trim().split('\n').map(line=>evaluate(JSON.parse(line)))
assert.equal(runs.length,2)
assert.deepEqual(runs[0].cases,runs[1].cases)
console.log(JSON.stringify(runs))
