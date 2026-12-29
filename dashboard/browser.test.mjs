// Exercise real browser controls, loopback transport and both native engines.
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('../', import.meta.url))
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
})
const errors = []
const pages = [
  'Overview',
  'Task board',
  'Approvals',
  'Skill library',
  'Evidence',
  'Analytics',
  'Handoffs',
]
async function exercise(backend, demo) {
  const work = await mkdtemp(root + 'target/web-test-')
  const server = spawn(
    'python3',
    [
      '-B',
      'dashboard/server.py',
      '--backend',
      backend,
      '--port',
      '0',
      ...(demo ? ['--demo'] : ['--store', work]),
    ],
    { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const ended = once(server, 'exit')
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('409')) errors.push(msg.text())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const fld = (name) => page.locator('dialog [name="' + name + '"]')
  const fill = async (fields) => {
    for (const [k, v] of Object.entries(fields)) await fld(k).fill(v)
  }
  const wait = (text) => page.getByText(text, { exact: true }).first().waitFor()
  const snap = async (name) => {
    if (backend === 'blood' && demo)
      await page.screenshot({ path: root + 'target/dashboard-' + name + '.png' })
  }
  async function nav(name) {
    if (await button('Open menu').isVisible()) await click('Open menu')
    await page.getByRole('link', { name, exact: true }).click()
    await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
    if (name === 'Evidence') await page.locator('.proof-check').first().waitFor()
    if (name === 'Handoffs') await page.locator('pre').waitFor()
  }
  async function save(name) {
    const done = page.waitForResponse(
      (r) => r.url().endsWith('/api') && r.request().postDataJSON().op !== 'state',
    )
    await page.locator('dialog').getByRole('button', { name, exact: true }).click()
    const res = await done
    assert.equal(res.status(), 200, await res.text())
    await page.locator('dialog').waitFor({ state: 'hidden' })
    await page.locator('.refresh:disabled').waitFor({ state: 'detached' })
  }
  async function review(goal, approve) {
    await page.locator('button.reviewlist').filter({ hasText: goal }).click()
    await page.locator('.decision').waitFor()
    assert(await button('Confirm approval').isDisabled())
    await page.getByLabel(approve ? 'Approve once' : 'Reject').check()
    await page
      .getByLabel('Reason for decision')
      .fill(approve ? 'Verified the target and cost' : 'Outside this review')
    const confirm = button(approve ? 'Confirm approval' : 'Confirm rejection')
    assert(
      await confirm.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return (
          box.left >= 0 &&
          box.right <= innerWidth &&
          box.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        )
      }),
      'Confirmation must be visible and reachable',
    )
    await snap('review')
    await save(approve ? 'Confirm approval' : 'Confirm rejection')
  }
  try {
    const [out] = await Promise.race([
      once(server.stdout, 'data'),
      ended.then(() => {
        throw Error('Startup failed')
      }),
    ])
    const origin = out.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue()
      errors.push('Unexpected external request')
      return route.abort()
    })
    await page.goto(origin)
    await page.locator('main h1').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert(!(await page.locator('aside').innerText()).toLowerCase().includes('backend'))
    await click('Workspace details')
    await page.locator('dialog summary').click()
    assert((await page.locator('dialog').innerText()).toLowerCase().includes(backend))
    await page.keyboard.press('Escape')
    if (demo) {
      assert.equal(await page.locator('.metricnum').first().innerText(), '8')
      await snap('overview')
      await page.locator('.attentionGroups button').filter({ hasText: 'Held funds' }).click()
      assert.equal(await page.locator('.attention .queueitem').count(), 2)
      await page.locator('.attention .queueitem').filter({ hasText: 'Review API changes' }).click()
      await fill({ amount: '4.00' })
      await page.locator('.costPreview').getByText('$11.30').waitFor()
      await click('Cancel')
      await nav('Task board')
      await page.getByLabel('Filter by progress').selectOption('ready')
      assert.equal(await page.locator('.kanban').count(), 1)
      await page.getByLabel('Filter by progress').selectOption('holds')
      assert.equal(await page.locator('.kanban').count(), 2)
      await nav('Approvals')
      await page.getByLabel('Filter by permission').selectOption('write')
      assert.equal(await page.locator('.reviewlist').count(), 1)
      await nav('Overview')
      await click('Switch to dark mode')
      await page.reload()
      await button('Switch to light mode').waitFor()
      await page.locator('main h1').waitFor()
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
      await snap('dark')
      await page.getByLabel('Spend period').selectOption('7')
      await page.getByRole('slider').press('ArrowLeft')
      assert.equal(await page.getByRole('slider').getAttribute('aria-valuenow'), '6')
      await page.keyboard.press('Control+k')
      await page.getByPlaceholder('Find a task, skill or page…').waitFor()
      await page.keyboard.type('checkout-a11y')
      await page.keyboard.press('Enter')
      await wait('Task details')
      await page.keyboard.press('Escape')
      for (const width of [1440, 1024, 768, 390, 350]) {
        await page.setViewportSize({ width, height: width > 900 ? 1000 : 844 })
        for (const name of pages) {
          await nav(name)
          const w = await page.evaluate(() => document.documentElement.scrollWidth)
          assert(w <= width, name + ' at ' + width + ' overflows to ' + w)
          if (width === 390 || width === 1440)
            await snap(name.toLowerCase().replaceAll(' ', '-') + '-' + width)
        }
        if (width === 768) await click('Switch to light mode')
      }
      await nav('Approvals')
      await review('Audit checkout accessibility', true)
      await page.getByRole('button', { name: /^Reserved/ }).click()
      await page
        .locator('button.reviewlist')
        .filter({ hasText: 'Audit checkout accessibility' })
        .click()
      await fill({ amount: '1.17' })
      await save('Settle reservation')
      await page
        .locator('.tabs')
        .getByRole('button', { name: /^Review / })
        .click()
      await review('Draft release notes', false)
      await page.locator('.tabs button').filter({ hasText: 'History' }).click()
      await page
        .locator('button.reviewlist')
        .filter({ hasText: 'Outside this review' })
        .first()
        .click()
      await wait('Decision details')
      await page.getByText('Release notes v2.4', { exact: true }).waitFor()
      await page.locator('dialog .decision').waitFor()
      await page.keyboard.press('Escape')
      await nav('Analytics')
      await wait('$200.37')
    } else {
      await wait('No active tasks')
      await nav('Skill library')
      await click('Configure')
      await fill({ local: 'Synthetic Local' })
      await save('Save model choices')
      await wait('Synthetic Local')
      await page.locator('main .heading').getByText('New skill').click()
      await page.getByLabel('Short name').fill('qa-check')
      await fill({
        purpose: 'Check notes',
        inputs: 'First, second',
        outputs: 'Report',
        tools: 'notes',
        tests: 'Read report',
        max: '10',
      })
      for (const v of ['read', 'spend'])
        await page.locator('[name=permissions][value=' + v + ']').check()
      await save('Save skill')
      await page.keyboard.press('Control+k')
      await page.getByPlaceholder('Find a task, skill or page…').fill('qa-check')
      await page.locator('dialog .result').filter({ hasText: 'Qa Check' }).click()
      await click('Save as copy')
      assert.equal(await page.getByLabel('Short name').inputValue(), 'qa-check-copy')
      await click('Cancel')
      await click('Use skill')
      const goal = 'Check evidence'
      await page.getByLabel('Task goal').fill(goal)
      await fill({
        budget: '1.25',
        constraints: 'Local, offline',
        acceptance: 'Confirm unique quote',
      })
      for (const v of ['read', 'spend']) await page.locator('[name=tool0][value=' + v + ']').check()
      await save('Create task')
      const card = page.locator('button.kanban').filter({ hasText: goal })
      await card.click()
      await click('Start task')
      await fill({ reason: 'Check local notes' })
      await save('Record start')
      await card.click()
      await click('Request action')
      await fill({ target: 'notes.md', amount: '1.26' })
      await click('Preview decision')
      await wait('Budget exceeded')
      await click('Edit request')
      await fill({ amount: '0.75' })
      await click('Preview decision')
      await wait('Review required')
      await save('Record request')
      await nav('Approvals')
      // A CLI writer changes the revision while the decision is on screen.
      await page.locator('button.reviewlist').filter({ hasText: goal }).click()
      await page.locator('.decision').waitFor()
      await page.getByLabel('Approve once').check()
      await page.getByLabel('Reason for decision').fill('This version only')
      execFileSync(
        root + 'target/release/' + (backend === 'blood' ? 'center' : 'center-blood'),
        ['evidence', 'check-evidence', 'decision', 'Other reviewer', 'Keep on hold'],
        { env: { CENTER_DIR: work }, timeout: 8000 },
      )
      await click('Confirm approval')
      await page.locator('dialog [role=alert]').waitFor()
      await click('Cancel')
      await click('Refresh workspace')
      await page.locator('.refresh:disabled').waitFor({ state: 'detached' })
      await review(goal, false)
      // A failed detail call must be retryable even when the revision is unchanged.
      let failOnce = true
      await page.route('**/api', async (route) => {
        if (failOnce && route.request().postDataJSON().op === 'detail') {
          failOnce = false
          return route.fulfill({ status: 409, json: { error: 'Synthetic refresh needed' } })
        }
        return route.fallback()
      })
      await page.getByRole('link', { name: 'Evidence', exact: true }).click()
      await wait('Synthetic refresh needed')
      await click('Refresh task')
      await page.locator('.proof-check').first().waitFor()
      const privateText = 'Synthetic <img> must remain private'
      for (const [type, fields] of [
        [
          'source',
          { 'Source ID': 'notes', Title: 'Notes', Origin: 'Local', 'Source text': privateText },
        ],
        ['quote', { 'Exact quote': privateText, Locator: 'Line 1' }],
        ['check', {}],
      ]) {
        await click('Add evidence')
        await page.getByLabel('Record type').selectOption(type)
        await fill(fields)
        await save('Record evidence')
      }
      await wait('Checked')
      await nav('Handoffs')
      for (const profile of ['Shareable', 'Private']) {
        await click(profile)
        await click('EVIDENCE.md')
        await page.locator('pre').waitFor()
        const preview = await page.locator('pre').textContent()
        const dl = page.waitForEvent('download')
        await click('Download ZIP')
        const download = await dl
        const files = unzipSync(await readFile(await download.path()))
        assert.deepEqual(Object.keys(files).sort(), ['ACCEPTANCE.md', 'EVIDENCE.md', 'SPEC.md'])
        assert.equal(strFromU8(files['EVIDENCE.md']), preview)
        assert.equal(
          Object.values(files)
            .map((x) => strFromU8(x))
            .join('')
            .includes(privateText),
          profile === 'Private',
        )
        assert.equal(download.suggestedFilename().includes('check-evidence'), profile === 'Private')
      }
      await nav('Task board')
      await card.click()
      await click('Record outcome')
      await page.getByLabel('Outcome', { exact: true }).selectOption('parked')
      await fill({ revisit: 'Next review', feedback: 'Waiting on evidence' })
      await save('Save outcome')
      await card.click()
      await click('Resume task')
      await save('Resume task')
      await card.click()
      await click('Record outcome')
      await fill({ revenue: '10.50', minutes: '30', stars: '5', feedback: 'Useful' })
      await save('Save outcome')
      await nav('Analytics')
      await wait('$21.00')
      await wait('Useful')
      const task = JSON.parse(await readFile(work + '/check-evidence.json', 'utf8'))
      assert.deepEqual(task.spec.constraints, ['Local, offline'])
      assert.equal(task.spec.routes.local, 'Synthetic Local')
      assert.equal(task.history.at(-1).action.revenue_cents, 1050)
      assert.equal(task.history.filter((e) => e.action.op === 'request').length, 1)
      assert(!task.history.some((e) => e.action.op === 'approve'))
      // A second skill incurs the cost. A refund belongs to the same request.
      const cli = (args, code = 0) => {
        const run = spawnSync(
          root + 'target/release/' + (backend === 'blood' ? 'center' : 'center-blood'),
          args,
          { env: { CENTER_DIR: work }, timeout: 8000, encoding: 'utf8' },
        )
        assert.equal(run.status, code, run.stderr)
      }
      const other = JSON.parse(await readFile(root + 'examples/skill.json', 'utf8'))
      other.name = 'second-skill'
      await writeFile(work + '/extra.pack', JSON.stringify(other))
      cli(['new', root + 'examples/task.json', root + 'examples/skill.json', work + '/extra.pack'])
      cli(['request', 'brief', 'second-skill', 'coding', 'draft', 'write', 'notes', '70'], 2)
      cli(['approve', 'brief', '1', 'Reviewed'])
      cli(['incident', 'brief', '1', '75', 'Reported overrun'])
      cli(['resolve', 'brief', '1', '65', 'Final price'])
      cli(['refund', 'brief', '1', '5', 'Partial credit'])
      cli(['observe', 'check-evidence', '7d', '2050', '50', '60', '7', '4', 'Revisited'])
      await click('Refresh workspace')
      await page
        .locator('.skillbars > div')
        .filter({ hasText: 'Second Skill' })
        .getByText('$0.60')
        .waitFor()
      await page.getByLabel('Compare results').selectOption('7d')
      await wait('Revisited')
      await wait('$20.00')
      await page.getByLabel('Compare results').selectOption('ship')
      await wait('Useful')
      // A manual report cannot silently revive a check on a different draft.
      for (const fields of [
        ['artifact', 'A', 'r1', 'First', 'a.md', 'A first draft'],
        ['check', 'skill.1.1', '6', 'max_words', '49'],
        ['artifact', 'B', 'r1', 'Second', 'b.md', 'Also short'],
        ['check', 'skill.1.1', '8', 'max_words', '49'],
        ['artifact', 'B', 'r2', 'Second', 'b.md', 'word '.repeat(60)],
        ['check', 'skill.1.1', '10', 'reported', 'pass', 'Manual pass'],
      ])
        cli(['proof', 'brief', ...fields])
      await click('Refresh workspace')
      await page.locator('.refresh:disabled').waitFor({ state: 'detached' })
      await nav('Overview')
      await page.locator('.attentionGroups button').filter({ hasText: 'Check evidence' }).click()
      await page
        .locator('.attention .queueitem')
        .filter({ hasText: 'Source or draft changed' })
        .click()
      const criterion = page
        .locator('.proof-check')
        .filter({ hasText: 'draft under 50 words' })
        .first()
      await criterion.getByText('Draft changed').waitFor()
      await criterion.getByRole('button', { name: 'Check again' }).click()
      assert.equal(await fld('Target event').inputValue(), '10')
      assert.equal(await fld('Expected').inputValue(), '49')
      await save('Record evidence')
      await criterion.getByText('Results disagree').waitFor()
      await criterion.getByText('Conflicting record #11').waitFor()
      await nav('Handoffs')
      await click('ACCEPTANCE.md')
      assert((await page.locator('pre').innerText()).includes('conflict'))
      // Freeze one exact quote and a word limit, then use the guided evidence flow.
      await nav('Task board')
      await page.locator('main .heading button.primary').click()
      await page.getByLabel('Task goal').fill('Verify the launch brief')
      const requirement = 'Find the launch date in the notes'
      await fill({ id: 'launch', acceptance: requirement })
      await fld('method-task.1').selectOption('quote')
      await fill({ 'expected-task.1': 'Friday at noon' })
      await fill({ acceptance: 'Another check\n' + requirement })
      assert.equal(await fld('expected-task.2').inputValue(), 'Friday at noon')
      await fill({ acceptance: 'Edited words' })
      await page.locator('.testReset').waitFor()
      assert(await button('Create task').isDisabled())
      await fill({ acceptance: requirement })
      await fld('method-skill.1.1').selectOption('max_words')
      await fill({ 'expected-skill.1.1': '0' })
      assert(await fld('expected-skill.1.1').evaluate((el) => !el.checkValidity()))
      await fill({ 'expected-skill.1.1': '49' })
      assert.equal(await page.locator('.testPreview').count(), 2)
      for (const width of [1440, 768, 350]) {
        await page.setViewportSize({ width, height: width > 900 ? 1000 : 844 })
        await page.locator('.testPlan').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        assert(await page.locator('.dialogbody').evaluate((el) => el.scrollWidth <= el.clientWidth))
        if (backend === 'blood')
          await page.screenshot({ path: root + 'target/dashboard-tests-' + width + '.png' })
      }
      await save('Create task')
      const launch = JSON.parse(await readFile(work + '/launch.json', 'utf8'))
      assert.deepEqual(launch.spec.required_tests, {
        version: 1,
        tests: [
          { criterion: 'task.1', method: 'quote', expected: 'Friday at noon', target: 'notes' },
          { criterion: 'skill.1.1', method: 'max_words', expected: '49', target: 'draft' },
        ],
      })
      await nav('Evidence')
      await page.getByLabel('Select task').selectOption('launch')
      const checks = page.locator('.proof-check')
      const step = (i, name) => checks.nth(i).getByRole('button', { name, exact: true }).click()
      await step(0, 'Add source')
      assert.equal(await fld('Source ID').inputValue(), 'notes')
      await fill({ Title: 'Launch', Origin: 'Studio', 'Source text': 'Due Friday at noon.' })
      await save('Record evidence')
      await step(0, 'Add quote')
      assert.equal(await fld('Exact quote').inputValue(), 'Friday at noon')
      assert(await fld('Exact quote').evaluate((el) => el.readOnly))
      await fill({ Locator: 'Line 1' })
      await save('Record evidence')
      await step(0, 'Run test')
      assert.equal(await fld('Target event').inputValue(), '2')
      assert.equal(await fld('Method').count(), 0)
      await save('Run test')
      await checks.first().getByText('Checked').waitFor()
      await step(1, 'Add draft')
      assert.equal(await fld('Artifact ID').inputValue(), 'draft')
      await fill({
        Revision: 'r1',
        Description: 'First version',
        'File reference': 'brief.md',
        'Artifact text': 'Ready on Friday.',
      })
      await save('Record evidence')
      await checks.nth(1).getByRole('button', { name: 'Run test' }).waitFor()
      await page.setViewportSize({ width: 1440, height: 1000 })
      await click('Switch to dark mode')
      if (backend === 'blood')
        await page.screenshot({ path: root + 'target/dashboard-guided-dark.png' })
      await click('Add evidence')
      await page.getByLabel('Record type').selectOption('check')
      await fld('Criterion').selectOption('skill.1.1')
      assert.equal(await fld('Target event').inputValue(), '4')
      assert.equal(await fld('Expected').count(), 0)
      await save('Run test')
      await wait('Selected checks passed')
      cli(['verify', 'launch', '--strict'])
      cli(['proof', 'launch', 'artifact', 'draft', 'r2', 'New version', 'brief.md', 'Revised.'])
      await click('Refresh workspace')
      await checks.nth(1).getByText('Draft changed').waitFor()
      await step(1, 'Run test')
      assert.equal(await fld('Target event').inputValue(), '6')
      await save('Run test')
      await wait('Selected checks passed')
      cli(['verify', 'launch', '--strict'])
      await nav('Handoffs')
      await page.getByLabel('Select task').selectOption('brief')
      await page.locator('pre').waitFor()
      // A missing selection must never silently export a different task.
      await writeFile(work + '/brief.json', '{}')
      await click('Refresh workspace')
      await wait('Selected task unavailable')
      assert.equal(await button('Download ZIP').count(), 0)
      await page.getByLabel('Select task').selectOption('check-evidence')
      await page.locator('pre').waitFor()
      await nav('Overview')
      await click('Refresh workspace')
      await wait('Incomplete queue')
      await click('Notifications')
      await page.locator('dialog [role=alert]').waitFor()
      assert(!(await page.locator('dialog').innerText()).includes('up to date'))
    }
    assert.deepEqual(errors, [])
    console.log(
      backend,
      demo
        ? 'demo, seven pages, five widths, themes, approval and settlement'
        : 'empty, configuration, intake, budget, rejection, proofs, exports and outcome',
      'passed',
    )
  } catch (error) {
    console.error(
      backend,
      page.url(),
      errors,
      (await page.locator('dialog, [role=alert]').allTextContents()).join('').slice(-600),
    )
    throw error
  } finally {
    server.kill('SIGINT')
    await page.context().close()
    await ended
    await rm(work, { recursive: true })
  }
}
try {
  for (const b of ['blood', 'rust']) for (const demo of [true, false]) await exercise(b, demo)
} finally {
  await browser.close()
}
