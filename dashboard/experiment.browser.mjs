import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// Run from the Experiments page of the disposable demo.
export async function testExperiment(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })
  const click = (name) => button(name).click()
  const file = async (name) => {
    const saved = page.waitForEvent('download')
    await click(name)
    return JSON.parse(await readFile(await (await saved).path(), 'utf8'))
  }
  await field('Peak memory').check()
  await click('Freeze new run')
  await page.getByText(/Collecting · 12 cases/).waitFor()
  const first = await field('Saved runs').inputValue()
  const template = await file('Download template')
  assert.equal(template.run_id, first)
  assert.equal(template.variants[0].samples[0].peak_ram_mib, null)
  await click('Score practice answers')
  await page
    .getByText(/1 decisive pair/)
    .first()
    .waitFor()
  await page.getByText('Peak memory · 128 MiB').first().waitFor()
  const raw = await file('Download score report')
  assert.equal(raw.study.objective, 'raw')
  assert.equal(raw.variants[0].first_verified, 10)
  const votes = await file('Download ballot')
  assert.equal(votes.length, 24)
  assert(!JSON.stringify(votes).includes('fixture-a'))
  for (const vote of votes)
    Object.assign(vote, {
      score: 3,
      reason: 'Synthetic review',
      key_valid: true,
      unsupported: false,
    })
  await field('Reviewer alias').fill('Example reviewer')
  await field('Completed ratings').setInputFiles({
    name: 'ratings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(votes)),
  })
  await page.getByLabel(/The reviewer checked/).check()
  await click('Save final review')
  await page.getByText(/Practice only. These are invented measurements/).waitFor()
  await click('Repeat with a new run ID')
  await page.getByText(/Collecting · 12 cases/).waitFor()
  assert.notEqual(await field('Saved runs').inputValue(), first)
  await field('Saved runs').selectOption(first)
  await page.getByText(/Reviewed · 12 cases/).waitFor()
  const start = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth)
  await field('Compare answers').selectOption('assisted')
  await field('Operator time (ms)').fill('1199')
  await click('Freeze new run')
  await page.getByText(/Assisted workflows · Minimum gain/).waitFor()
  const assisted = await file('Download template')
  assert.equal(assisted.variants[0].samples[0].operator_ms, null)
  await click('Score practice answers')
  await page
    .getByText(/Limits exceeded or unmeasured · Operator time/)
    .first()
    .waitFor()
  const report = await file('Download score report')
  assert.equal(report.study.objective, 'assisted')
  assert.equal(report.study.limits.operator_ms, 1199)
  assert.equal(report.variants[0].operator_ms, 1200)
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth)
  const cases = await file('Download cases')
  for (const key of ['run_id', 'dataset_version', 'metrics']) delete cases[key]
  await field('Compare answers').selectOption('raw')
  await field('Dataset').selectOption('local')
  await page.getByLabel(/Version 2 cases/).setInputFiles({
    name: 'cases.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(cases)),
  })
  const sources = await file('Download blank source map')
  assert.equal(Object.keys(sources).length, 12)
  for (const [id, value] of Object.entries(sources)) {
    assert.deepEqual(value, { origins: [], exposed: null })
    Object.assign(value, { origins: ['document-' + id], exposed: false })
  }
  sources['case-4'].origins.push('document-case-1')
  const mapField = page.getByLabel(/Source map/)
  const reviewed = page.getByLabel(/I checked the origins/)
  const mapFile = {
    name: 'sources.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sources)),
  }
  await mapField.setInputFiles(mapFile)
  await reviewed.check()
  await page.getByLabel(/Version 2 cases/).setInputFiles({
    name: 'revised.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(cases)),
  })
  assert.equal(await mapField.inputValue(), '')
  assert.equal(await reviewed.isChecked(), false)
  await reviewed.check()
  await mapField.setInputFiles(mapFile)
  assert.equal(await reviewed.isChecked(), false)
  await reviewed.check()
  await click('Freeze new run')
  await page.getByText('Excluded from pairs · case-4').waitFor()
  await page.getByText(/Holdouts overlap development/).waitFor()
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth)
  const input = page.getByLabel(/Version 2 cases/)
  cases.cases[1].input = 'Capital of France?'
  cases.cases[1].expected = 'Paris'
  cases.cases[2].input = 'Name the French capital.'
  cases.cases[2].expected = 'Paris'
  await input.setInputFiles({
    name: 'repeated.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(cases)),
  })
  await mapField.setInputFiles(mapFile)
  await reviewed.check()
  await click('Check repeated answers')
  const independent = page.getByLabel(/I checked that these questions/)
  await page.getByText('Capital of France?', { exact: true }).waitFor()
  await page.getByText('Name the French capital.', { exact: true }).waitFor()
  await independent.check()
  await mapField.setInputFiles(mapFile)
  assert.equal(await independent.count(), 0)
  assert.equal(await reviewed.isChecked(), false)
  await reviewed.check()
  await click('Check repeated answers')
  await independent.waitFor()
  await click('Freeze new run')
  await page.getByText('Review together · case-2, case-3').waitFor()
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth)
  await page.setViewportSize(start)
  // Leave the old quick-comparison test independent of the selected saved report.
  await field('Saved runs').selectOption('')
  await page.getByText(/Collecting · 12 cases/).waitFor({ state: 'hidden' })
}
