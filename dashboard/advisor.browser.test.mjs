// Loopback-only fixture exercises consent, cancellation, attribution and removal.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
})
const calls = []
const model = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  calls.push(JSON.parse(JSON.parse(raw).messages[1].content))
  if (calls.length % 2) return // First request waits for a cancel.
  const content = JSON.stringify({ ranked: ['skill.1.1', 'local', 'submit'], skill: 'briefing' })
  res.end(JSON.stringify({ choices: [{ message: { content } }] }))
})
model.listen(0, '127.0.0.1')
await once(model, 'listening')
try {
  for (const backend of ['blood', 'rust']) {
    const store = await mkdtemp(tmpdir() + '/center-advisor-')
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(20000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const bin = root + 'target/release/' + (backend === 'blood' ? 'center-blood' : 'center')
    execFileSync(
      bin,
      ['new', root + 'examples/required-tests.json', root + 'examples/skill.json'],
      { env: { CENTER_DIR: store } },
    )
    const before = await readFile(store + '/brief.json')
    const srv = spawn(
      'python3',
      [
        '-B',
        root + 'dashboard/server.py',
        '--backend',
        backend,
        '--store',
        store,
        '--port',
        '0',
        '--local-model',
        'fixture',
        '--model-port',
        String(model.address().port),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    )
    try {
      const [log] = await once(srv.stdout, 'data')
      const url = log.toString().match(/http:\/\/127.0.0.1:\d+/)[0]
      await page.goto(url)
      const click = (name) => page.getByRole('button', { name, exact: true }).click()
      const fits = async () =>
        assert(
          await page
            .locator('dialog .dialogbody')
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        )
      const check = page.getByText('Local model suggestions', { exact: false }).first()
      const panel = page
        .locator('details.guideSection')
        .filter({ hasText: 'Local model suggestions' })
      if (backend === 'rust') await click('Switch to dark mode')
      await click('Task guide')
      await check.click()
      await click('Review model input')
      await panel.getByText('What the model can see').waitFor()
      assert(!(await panel.locator('pre').innerText()).includes('quiet launch'))
      await fits()
      await click('Send these fields to the local model')
      await panel.getByText('Waiting for the first response…').waitFor()
      await click('Cancel suggestion')
      await panel.getByText('Suggestion cancelled.', { exact: false }).waitFor()
      await panel.getByText('Optional text to share', { exact: false }).click()
      await panel.getByRole('checkbox', { name: /Constraint 1/ }).check()
      await click('Review model input')
      await page.setViewportSize({ width: 350, height: 790 })
      await panel.getByText('What the model can see').waitFor()
      await fits()
      await panel
        .getByText('What the model can see')
        .evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.screenshot({ path: root + 'target/guide-' + backend + '-mobile.png' })
      await click('Send these fields to the local model')
      await panel.getByText('Priorities suggested by fixture').waitFor()
      await panel.getByText('An unsupported or repeated suggestion was excluded.').waitFor()
      assert.deepEqual(calls.at(-1).shared_text, { 'constraint.1': 'Keep drafts local' })
      assert.deepEqual(calls.at(-2).shared_text, {})
      await panel.getByRole('checkbox', { name: /49 words/ }).check()
      await panel.getByRole('button', { name: 'Review selected steps' }).click()
      await fits()
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.screenshot({ path: root + 'target/guide-' + backend + '-desktop.png' })
      await click('Add 1 to plan')
      const closed = () => page.locator('dialog').waitFor({ state: 'hidden' })
      await closed()
      const steps = async () =>
        JSON.parse(await readFile(store + '/.dashboard/planning.json', 'utf8')).plan.brief.steps
      assert.deepEqual((await steps())[0].origin, {
        source: 'local',
        model: 'fixture',
        revision: 0,
        version: '1',
      })
      await click('Task guide')
      await page.getByText('Saved suggestions (1)').click()
      await page.getByText('Task revision 0', { exact: false }).waitFor()
      await click('Remove step')
      await click('Confirm removal')
      await closed()
      assert.deepEqual(await steps(), [])
      assert.deepEqual(before, await readFile(store + '/brief.json'))
      assert.deepEqual(errors, [])
      console.log(backend, 'advisor workflow passed')
    } finally {
      srv.kill()
      await page.close()
      await rm(store, { recursive: true, force: true })
    }
  }
} finally {
  model.closeAllConnections()
  model.close()
  await browser.close()
}
