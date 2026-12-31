// Synthetic operator journey and bounded warm-navigation soak. No real workspace.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

process.chdir(import.meta.dirname)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
})
import { readFile } from 'node:fs/promises'
let count = 0, interrupt = false
const fixture = createServer(async (req, res) => {
  let raw = ''
  for await (const part of req) raw += part
  const body = JSON.parse(raw)
  assert.equal(req.url, '/v1/chat/completions')
  assert.equal(body.model, 'test-reviewer')
  assert.equal(body.tools, undefined)
  const input = JSON.parse(body.messages[1].content)
  assert.deepEqual(Object.keys(input).sort(), ['criteria', 'mode', 'proposal', 'reviewer'])
  assert.deepEqual(input.proposal, input.mode === 'challenge' ? 'Draft for review' : {'1':'Draft for review'})
  const content = JSON.stringify(
    Object.fromEntries(Object.keys(input.criteria).map((id) => [id, input.mode === 'challenge' ? { support: 'Draft', contrary: 'review' } : (body.response_format.json_schema.schema.properties[id].type === 'object'
      ? { focus: body.response_format.json_schema.schema.properties[id].properties.focus.enum[0], decision: '1 partial' }
      : '1 partial')])),
  )
  count++
  if (interrupt) {
    interrupt = false
    res.writeHead(503)
    return res.end()
  }
  res.end(JSON.stringify({ choices: [{ message: { content } }] }))
})
fixture.listen(0, '127.0.0.1')
await once(fixture, 'listening')
try {
  for (const backend of ['blood', 'rust']) {
    const srv = spawn(
      'python3',
      [
        '-B',
        'server.py',
        '--backend',
        backend,
        '--port',
        '0',
        '--demo',
        '--review-model',
        'test-reviewer',
        '--review-port',
        String(fixture.address().port),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    )
    try {
      const origin = (await once(srv.stdout, 'data'))[0]
        .toString()
        .match(/http:\/\/127.0.0.1:\d+/)[0]
      const page = await browser.newPage({
        viewport: { width: 1440, height: 960 },
        reducedMotion: 'reduce',
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(20000)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const click = (name) => button(name).click()
      const summary = (text) => page.locator('summary').filter({ hasText: text }).first().click()
      const go = async (hash) => {
        await page.goto(origin + '/#' + hash)
        await page.locator('main h1').waitFor()
      }
      const fits = async () =>
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await go('overview')
      await click('Hide charts')
      await page.reload()
      await click('Show charts')
      await page.keyboard.press('Control+k')
      await page.locator('input[aria-label="Search workspace"]').fill('Read daily briefing')
      await page.keyboard.press('Enter')
      await page.getByRole('heading', { name: 'Daily briefing' }).waitFor()
      await summary('Recurring problems')
      await fits()
      await page.screenshot({ path: resolve('../target/v02-' + backend + '-desktop.png') })
      await go('projects')
      await click('Milestone schedule')
      await page.locator('button.scheduleRow').first().click()
      await summary('Replay task')
      await click('Next event')
      assert.equal(await page.getByLabel('History position').inputValue(), '2')
      await page.keyboard.press('Escape')
      await click('Task guide')
      await summary('Prepare a context packet')
      const packet = page
        .locator('dialog details')
        .filter({ hasText: 'Copy context' })
        .locator('pre')
      const minimal = await packet.innerText()
      await page.getByLabel('Include goal, constraints').check()
      assert((await packet.innerText()).length > minimal.length)
      await summary('Compare routes and forecast')
      await page.getByLabel('Compare routes for skill').waitFor()
      await summary('Independent proposal review')
      const before = count
      await page.getByLabel('Proposal for review').fill('Draft for review')
      await click('Preview review input')
      await button('Send preview to reviewer').waitFor()
      assert.equal(count, before)
      await page.getByLabel('Proposal for review').fill('Changed')
      assert.equal(await button('Send preview to reviewer').count(), 0)
      await page.getByLabel('Proposal for review').fill('Draft for review')
      await click('Preview review input')
      await click('Send preview to reviewer')
      await page.getByText('Advisory review', { exact: true }).waitFor()
      await page.locator('q').filter({ hasText: 'Draft for review' }).first().waitFor()
      assert.equal(count, before + 1)
      await button('Preview independent check').first().click()
      await page.getByText('Look for counterevidence', { exact: true }).waitFor()
      assert.equal(count, before + 1)
      await click('Send preview to reviewer')
      await page.getByText('Separate model request', { exact: true }).waitFor()
      await summary('Record your decision')
      await page.getByLabel('Conflict decision').selectOption('refuted')
      await page.getByLabel('Reason', { exact: true }).fill('No actual dispute')
      await click('Add decision')
      await page.getByText('refuted', { exact: true }).waitFor()
      await summary('Keep a private record')
      assert(await button('Download private review').isDisabled())
      await page.getByLabel('Include requirement labels').check()
      const pending = page.waitForEvent('download')
      await click('Download private review')
      const record = JSON.parse(await readFile(await (await pending).path()))
      assert.equal(record.session, undefined)
      assert.equal(record.decisions[0].reason, 'No actual dispute')
      assert.equal(record.findings[0].contrary.text, 'review')
      const proposal = page.getByLabel('Proposal for review')
      await proposal.fill('Changed')
      await proposal.fill('Draft for review')
      interrupt = true
      await click('Preview review input')
      await click('Send preview to reviewer')
      await click('Retry unfinished checks')
      assert.equal(count, before + 3)
      await click('Send preview to reviewer')
      await page.locator('.reviewDesk q').first().waitFor()
      assert.equal(count, before + 4)
      await page.setViewportSize({ width: 390, height: 844 })
      await proposal.fill('📦 12 mugs per carton. Invoice lists 15 mugs per carton.')
      await button('Compare passages').first().click()
      await proposal.evaluate(el => el.setSelectionRange(3, 10))
      await click('Use selection as support')
      await proposal.evaluate(el => el.setSelectionRange(el.value.indexOf('15'), el.value.indexOf('15') + 7))
      await click('Use selection as counterevidence')
      await click('Record comparison')
      await page.getByText('Your comparison', { exact: true }).waitFor()
      await fits()
      assert.equal(count, before + 4)
      await page.setViewportSize({ width: 1440, height: 960 })
      await page.keyboard.press('Escape')
      await go('knowledge')
      await click('Add lesson')
      for (const [key, value] of Object.entries({
        project: 'Launch',
        fact: 'Read the source twice',
        source: 'Synthetic notes',
        quote: 'Compare the original',
      }))
        await page.locator('input[name=' + key + ']').fill(value)
      await click('Save lesson')
      await page.getByText('Lesson · Read the source twice', { exact: true }).waitFor()
      await click('Only lessons')
      await click('Replace')
      await page.locator('input[name=fact]').fill('Recheck every number')
      await click('Save lesson')
      await page.getByText('Lesson · Recheck every number', { exact: true }).waitFor()
      await page
        .locator('article')
        .filter({ hasText: 'Recheck every number' })
        .getByText('Remove', { exact: true })
        .click()
      await click('Confirm removal')
      await page
        .getByText('Lesson · Recheck every number', { exact: true })
        .waitFor({ state: 'detached' })
      await go('budgets')
      await summary('Forecast remaining project costs')
      await page.getByText(/active tasks covered/).first().waitFor()
      await go('analytics')
      await page.getByRole('heading', { name: 'Agent performance' }).waitFor()
      await click('Switch to dark mode')
      await page.setViewportSize({ width: 360, height: 800 })
      await fits()
      await go('today')
      await page.getByRole('heading', { name: 'Daily briefing' }).waitFor()
      await fits()
      await page.screenshot({ path: resolve('../target/v02-' + backend + '-phone.png') })
      await go('projects')
      await click('Milestone schedule')
      await fits()
      await page.setViewportSize({ width: 1280, height: 900 })
      const cdp = await page.context().newCDPSession(page)
      const samples = []
      const cycles = Number(process.env.CENTER_SOAK_CYCLES || 10)
      for (let i = 0; i <= cycles; i++) {
        await go('today')
        await page.getByRole('heading', { name: 'Daily briefing' }).waitFor()
        await go('projects')
        await button('Milestone schedule').waitFor()
        if (i % 10 === 0) {
          await cdp.send('HeapProfiler.collectGarbage')
          const heap = await cdp.send('Runtime.getHeapUsage')
          const dom = await cdp.send('Memory.getDOMCounters')
          samples.push([i, heap.usedSize, dom.nodes, dom.jsEventListeners])
        }
      }
      assert.deepEqual(errors, [])
      console.log(JSON.stringify({ backend, samples }))
      await page.close()
    } finally {
      srv.kill()
      await once(srv, 'exit')
    }
  }
} finally {
  fixture.close()
  await browser.close()
}
