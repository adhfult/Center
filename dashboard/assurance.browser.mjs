import assert from 'node:assert/strict'

import { chromium } from 'playwright-core'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { resolve } from 'node:path'
const base = resolve(import.meta.dirname, '..')
process.chdir(import.meta.dirname)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
})
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
try {
  for (const backend of ['blood', 'rust']) {
    const dir = await mkdtemp(base + '/target/audit-browser-')
    const cli = (...args) =>
      execFileSync(
        base + '/target/release/' + (backend === 'blood' ? 'center-blood' : 'center'),
        args,
        { env: { CENTER_DIR: dir }, stdio: 'pipe' },
      ).toString()
    const seed = await json('../examples/task.json')
    for (const id of ['east', 'west']) {
      await writeFile(
        dir + '/input',
        JSON.stringify({ ...seed, id, goal: 'Review proposal ' + id }),
      )
      cli('new', dir + '/input', '../examples/skill.json')
    }
    try {
      cli('request', 'east', 'briefing', 'local', 'draft', 'write', 'document.md', '80')
    } catch (err) {
      if (err.status !== 2) throw err
    }
    const server = spawn('python3', [
      '-B',
      'server.py',
      '--backend',
      backend,
      '--port',
      '0',
      '--store',
      dir,
    ])
    const page = await browser.newPage({
      viewport: { width: 350, height: 844 },
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const hidden = () => page.locator('dialog[open]').waitFor({ state: 'hidden' })
    const review = async () => {
      await page.locator('button.reviewlist').first().click()
      await page.getByLabel('Approve once').check()
      await page.getByLabel('Reason for decision').fill('Independent budget review')
    }
    try {
      const origin = (await once(server.stdout, 'data'))[0]
        .toString()
        .match(/http:\/\/127.0.0.1:\d+/)[0]
      await page.goto(origin + '/#approvals')
      await review()
      assert.match(await page.locator('dialog').innerText(), /Individual budget/)
      cli('envelope', 'week', '100', 'east', 'west')
      await click('Confirm approval')
      await page.locator('dialog [role=alert]').waitFor()
      assert.equal((await json(dir + '/east.json')).history.length, 1)
      await page.keyboard.press('Escape')
      await hidden()
      await page.reload()
      await review()
      assert.match(await page.locator('dialog').innerText(), /Shared budget · week/)
      await click('Confirm approval')
      await hidden()
      assert.equal((await json(dir + '/east.json')).history.length, 2)
      await page.goto(origin + '/#today')
      await page.getByText('Customize Today').click()
      await page.getByLabel('Recent outcomes', { exact: true }).uncheck()
      await page.reload()
      await page.locator('main h1').waitFor()
      assert.equal(await page.getByRole('heading', { name: 'Recent outcomes' }).count(), 0)
      await page.getByText('Customize Today').click()
      await page.getByLabel('Recent outcomes', { exact: true }).check()
      await page.getByText('Customize Today').click()
      const link = page.locator('main .workLink').first()
      await link.waitFor()
      let early = 0
      const rounds = Number(process.env.CENTER_ESC_TESTS || 100)
      await page.route('**/api', async (route) => {
        if (route.request().postDataJSON()?.op === 'detail' && early < Math.floor(rounds / 3))
          await new Promise((r) => setTimeout(r, 85))
        await route.continue()
      })
      for (let i = 0; i < rounds; i++) {
        await link.focus()
        await page.keyboard.press('Enter')
        await page.locator(i % 3 === 2 ? 'dialog.wide[open]' : 'dialog[open]').waitFor()
        if (await page.locator('dialog').evaluate((el) => el.innerText.includes('Opening task')))
          early++
        await page.keyboard.press('Escape')
        await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 1500 })
        assert(
          await link.evaluate((el) => document.activeElement === el),
          'keyboard focus not restored',
        )
      }
      assert(early > 0 && early < rounds)
      console.log(
        backend,
        rounds,
        'cancellations with focus restored, including',
        early,
        'during loading',
      )
      await page.unrouteAll({ behavior: 'wait' })
      // Hide the only group's pending settlement by removing its sibling from replay.
      const original = await readFile(dir + '/west.json')
      await writeFile(dir + '/west.json', '{}')
      await page.reload()
      await page.locator('main h1').waitFor()
      const warning = await page.locator('main').innerText()
      assert.match(warning, /Workspace needs attention/)
      assert.doesNotMatch(
        warning,
        /Your queue is clear|No open requests|No project warnings|All caught up/,
      )
      await page.goto(origin + '/#analytics')
      await page.getByRole('heading', { name: 'Analytics', exact: true }).waitFor()
      assert.equal(await page.locator('main .workStats').count(), 0)
      await writeFile(dir + '/west.json', original)
      cli('incident', 'east', '1', '130', 'Invoice')
      await page.goto(origin + '/#approvals/reserved')
      await page.reload()
      await page.locator('button.reviewlist').first().click()
      await page.getByText(/provisional deficit/).waitFor()
      await page.locator('dialog select').selectOption('loss')
      await page.locator('dialog [name=amount]').fill('1.30')
      await page.locator('dialog [name=evidence]').fill('Invoice reference')
      await page.locator('dialog [name=reason]').fill('Reviewed')
      await click('Confirm excess cost')
      await hidden()
      await page.goto(origin + '/#task-board')
      await page.locator('.kanban').filter({ hasText: 'Review proposal east' }).click()
      await click('Record a credit')
      await page.locator('dialog input').first().fill('0.40')
      await page.locator('dialog input').last().fill('Statement adjustment')
      await click('Confirm recorded credit')
      await hidden()
      const east = JSON.parse(cli('summary', '--json')).tasks.find((t) => t.spec.id === 'east')
      assert.deepEqual([east.spent, east.loss, east.available], ['80', '10', '10'])
      await page.goto(origin + '/#simulation')
      await page.getByLabel('Select task').selectOption('east')
      await click('Run simulation')
      await page.getByText('Verified history', { exact: true }).waitFor()
      assert.match(await page.locator('main').innerText(), /\$0\.90 spent/)
      const t = await json(dir + '/west.json')
      for (let i = 1; i <= 498; i++) {
        const id = 'test' + i
        await writeFile(
          dir + '/' + id + '.json',
          JSON.stringify({
            version: 2,
            spec: { ...t.spec, id, goal: 'Review task ' + i },
            skills: t.skills,
            history: [],
          }),
        )
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(origin + '/#projects')
      await page.reload()
      await page.locator('.workNode').nth(23).waitFor()
      const cdp = await page.context().newCDPSession(page)
      const cpu = process.argv.includes('--thread-time')
      await cdp.send('Performance.enable', { timeDomain: cpu ? 'threadTicks' : 'timeTicks' })
      const metrics = await cdp.send('Performance.getMetrics')
      console.log(
        backend,
        '500 task project page',
        await page.locator('main *').count(),
        'HTML/SVG elements, current JS heap MiB',
        Math.round(metrics.metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1048576),
      )
      assert.equal(await page.locator('.workNode').count(), 24)
      const firstCard = page.locator('.workNode').first()
      await firstCard.locator('summary').click()
      await firstCard.getByText(/triage →/).waitFor()
      await page.getByLabel('Go to page').selectOption('20')
      await page.getByText('481–500 of 500').waitFor()
      assert.equal(await page.locator('.workNode').count(), 20)
      const tree = await cdp.send('Accessibility.getFullAXTree')
      for (const name of ['Projects', 'Previous page', 'Go to page', 'Project timeline'])
        assert(
          tree.nodes.some((node) => node.name?.value === name),
          'Missing accessible name ' + name,
        )
      if (cpu) {
        // Only the foreground renderer thread. Excludes network, browser UI,
        // scheduler wait and the majority of paint/compositor work.
        const metrics = async () =>
          Object.fromEntries(
            (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
          )
        for (const activity of [false, true]) {
          if (activity) {
            await click('Activity')
            await page.getByLabel('Follow task').selectOption('east')
          }
          const samples = []
          for (let i = 0; i <= 20; i++) {
            await page.getByRole('link', { name: 'Overview', exact: true }).click()
            await page.locator('.workNode').first().waitFor({ state: 'hidden' })
            const before = await metrics()
            const start = performance.now()
            await page.getByRole('link', { name: 'Projects', exact: true }).click()
            await page.locator('.workNode').nth(23).waitFor()
            const elapsed = performance.now() - start
            const after = await metrics()
            const times = [
              'ThreadTime',
              'TaskDuration',
              'ScriptDuration',
              'LayoutDuration',
              'RecalcStyleDuration',
            ].map((k) => (after[k] - before[k]) * 1000)
            assert(times.every(Number.isFinite))
            if (i) samples.push([elapsed, ...times].map((n) => Math.round(n * 10) / 10))
          }
          console.log(JSON.stringify({ backend, activity, samples }))
        }
        continue
      }
      if (process.argv.includes('--activation')) {
        // The driver includes selector lookup and actionability checks. Take a
        // second measurement on the page from the real click to a frame after
        // layout. A double animation frame is a paint opportunity, not a
        // measurement of the display hardware.
        await page.evaluate(() => {
          document.addEventListener(
            'click',
            (event) => {
              if (!event.target.closest('a[href="#projects"]')) return
              const start = performance.now()
              window.completion = new Promise((resolve) => {
                function check() {
                  const cards = document.querySelectorAll('.workNode')
                  if (
                    cards.length === 24 &&
                    cards[0].getBoundingClientRect().height > 0 &&
                    getComputedStyle(cards[0]).visibility === 'visible'
                  ) {
                    requestAnimationFrame(() => resolve(performance.now() - start))
                  } else requestAnimationFrame(check)
                }
                requestAnimationFrame(check)
              })
            },
            true,
          )
        })
        for (const activity of [false, true]) {
          if (activity) {
            await click('Activity')
            await page.getByLabel('Follow task').selectOption('east')
          }
          const samples = []
          for (let i = 0; i <= 50; i++) {
            await page.getByRole('link', { name: 'Overview', exact: true }).click()
            await page.locator('.workNode').first().waitFor({ state: 'hidden' })
            await page.evaluate(() => {
              window.completion = undefined
            })
            const t = performance.now()
            await page.getByRole('link', { name: 'Projects', exact: true }).click()
            await page.locator('.workNode').nth(23).waitFor()
            const driver = performance.now() - t
            const frame = await page.evaluate(() => window.completion)
            assert(Number.isFinite(frame))
            if (i) samples.push([Math.round(driver), Math.round(frame)])
          }
          console.log(JSON.stringify({ backend, activity, samples }))
        }
        assert.deepEqual(errors, [])
        continue
      }
      if (process.argv.includes('--profile')) {
        // Optional paired runs alternate frontends on the same fixture, server
        // and browser tab. Only load a trusted prior local build for --paired.
        const paired = process.argv.includes('--paired')
        let version = 'current'
        if (paired) {
          for (const file of ['app.js', 'app.css']) {
            await page.route(origin + '/' + file, (route) =>
              route.fulfill({
                path: resolve(
                  version === 'current' ? 'public' : '../target/baseline-7590a80',
                  file,
                ),
              }),
            )
          }
        }
        for (let block = 0; block < (paired ? 10 : 1); block++) {
          const priorFirst = backend === 'blood' ? 0 : 1
          version = paired && block % 2 === priorFirst ? 'baseline' : 'current'
          if (paired) {
            await page.reload()
            await page.locator('.workNode').nth(23).waitFor()
            await page.evaluate(() => document.fonts.ready)
          }
          for (const activity of [false, true]) {
            if (activity) {
              await click('Activity')
              await page.getByLabel('Follow task').selectOption('east')
            }
            const observations = []
            for (let i = 0; i <= (paired ? 10 : 50); i++) {
              await page.getByRole('link', { name: 'Overview', exact: true }).click()
              await page.locator('.workNode').first().waitFor({ state: 'hidden' })
              const metrics = async () =>
                Object.fromEntries(
                  (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
                )
              const before = await metrics()
              const start = performance.now()
              await page.getByRole('link', { name: 'Projects', exact: true }).click()
              await page.locator('.workNode').nth(23).waitFor()
              const elapsed = performance.now() - start
              const after = await metrics()
              if (i)
                observations.push(
                  [elapsed, (after.TaskDuration - before.TaskDuration) * 1000].map(Math.round),
                )
            }
            console.log(JSON.stringify({ backend, block, version, activity, observations }))
          }
        }
        assert.deepEqual(errors, [])
        continue
      }
      await page.getByRole('link', { name: 'Overview', exact: true }).click()
      await page.getByRole('button', { name: /Needs a test/ }).click()
      assert.equal(await page.locator('.attention .queueitem').count(), 24)
      await page.locator('.attention').getByLabel('Next page').click()
      await page
        .locator('.attention')
        .getByText(/25–48 of/)
        .waitFor()
      await page.getByRole('link', { name: 'Projects', exact: true }).click()
      await click('Activity')
      await page.getByLabel('Follow task').selectOption('east')
      const results = []
      for (let i = 0; i < 5; i++) {
        await page.getByRole('link', { name: 'Overview', exact: true }).click()
        await page.locator('.workNode').first().waitFor({ state: 'hidden' })
        const t0 = Date.now()
        await page.getByRole('link', { name: 'Projects', exact: true }).click()
        await page.locator('.workNode').nth(23).waitFor()
        results.push(Date.now() - t0)
      }
      assert.equal(await page.getByLabel('Follow task').inputValue(), 'east')
      const follow = page.getByRole('combobox', { name: 'Follow task' })
      const panel = page.getByRole('region', { name: 'Activity inspector' })
      assert.equal(await follow.locator('option').count(), 500)
      await follow.press('End')
      assert.equal(
        await follow.inputValue(),
        await follow.locator('option').last().getAttribute('value'),
      )
      await follow.selectOption('test1')
      await panel.getByText('No records yet.').waitFor()
      const panelWidth = await panel.evaluate((el) => el.offsetWidth)
      const timelineWidth = await page.locator('main').evaluate((el) => el.offsetWidth)
      // Both landing views have been visited. The inactive view must never be
      // actionable, or serve an old summary once the workspace changes.
      const heading = async (name) => {
        assert.equal(await page.locator('main.largeLanding').count(), 1)
        await page.locator('main h1:focus').filter({ hasText: name }).waitFor()
        assert.equal(new URL(page.url()).hash, '#' + name.toLowerCase())
        assert.equal(await page.evaluate(() => window.scrollY), 0)
        assert.equal(
          await page.locator('nav a[aria-current=page]').getAttribute('aria-label'),
          name,
        )
      }
      const overview = page.getByRole('link', { name: 'Overview', exact: true })
      const projects = page.getByRole('link', { name: 'Projects', exact: true })
      const timeline = page.getByRole('combobox', { name: 'Project timeline' })
      await page.locator('.bell i').waitFor()
      const refreshButton = await page.locator('.heading .refresh').elementHandle()
      assert.equal(await page.locator('.workNode:visible').count(), 24)
      await page.evaluate(() => window.scrollTo(0, 450))
      await overview.focus()
      await page.keyboard.press('Enter')
      await heading('Overview')
      assert(await refreshButton.evaluate((el) => el === document.querySelector('.heading .refresh')))
      await refreshButton.dispose()
      assert.equal(await timeline.count(), 0)
      assert.equal(await page.locator('.workNode:visible').count(), 0)
      await page.goBack()
      await heading('Projects')
      await timeline.waitFor()
      await page.goForward()
      await heading('Overview')
      assert.equal(await panel.evaluate((el) => el.offsetWidth), panelWidth)
      assert.equal(await page.locator('main').evaluate((el) => el.offsetWidth), timelineWidth)
      assert.equal(await follow.inputValue(), 'test1')
      const update = await json(dir + '/test1.json')
      update.spec.goal = 'Updated while away'
      await writeFile(dir + '/test1.json', JSON.stringify(update))
      const reload = async () => {
        const response = page.waitForResponse(
          (r) =>
            r.url() === origin + '/api' &&
            r.request().postDataJSON()?.op === 'state' &&
            r.request().postDataJSON()?.ifCurrent === '',
        )
        await Promise.all([response, click('Refresh workspace')])
        await page.locator('.refresh:disabled').waitFor({ state: 'detached' })
      }
      const refreshed = page.waitForResponse(r => r.url() === origin + '/api' &&
        r.request().postDataJSON()?.op === 'state' && r.request().postDataJSON()?.incremental)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      const delta = await (await refreshed).json()
      assert(delta.deltaFrom)
      assert.deepEqual(delta.tasks.map(t => t.spec.id), ['test1'])
      assert.equal(delta.taskOrder.length, 500)
      await follow.locator('option:checked').filter({ hasText: 'Updated while away' })
        .waitFor({ state: 'attached' })
      assert.equal(await follow.inputValue(), 'test1')
      assert.equal(await follow.locator('option:checked').textContent(), 'Updated while away')
      await projects.click()
      await heading('Projects')
      await page.locator('.workNode').getByText('Updated while away', { exact: true }).waitFor()
      await firstCard.locator('summary').click()
      await firstCard.getByText(/triage →/).waitFor()
      await overview.click()
      await heading('Overview')
      await projects.click()
      await heading('Projects')
      assert.equal(await page.locator('.workNode details[open]').count(), 0)
      await overview.click()
      await heading('Overview')
      await page.setViewportSize({ width: 350, height: 844 })
      await click('Open menu')
      await projects.click()
      await heading('Projects')
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert(await timeline.evaluate((el) => el.clientWidth >= 120))
      assert(
        await page
          .getByRole('combobox', { name: 'Go to page' })
          .evaluate((el) => parseFloat(getComputedStyle(el).paddingRight) >= 28),
      )
      assert.equal(await follow.inputValue(), 'test1')
      assert(
        await panel.evaluate((el) => el.clientWidth >= 270 && el.scrollWidth <= el.clientWidth),
      )
      if (backend === 'blood')
        await page.screenshot({ path: base + '/target/activity-large-mobile.png' })
      await writeFile(dir + '/test1.json', '{}')
      await reload()
      await page.getByRole('heading', { name: 'Workspace needs attention' }).waitFor()
      assert.equal(await page.locator('.landingView,.workNode,.attention,.inspector').count(), 0)
      await writeFile(dir + '/test1.json', JSON.stringify(update))
      await reload()
      await page.locator('.workNode').nth(23).waitFor()
      await click('Close activity')
      assert.equal(await panel.count(), 0)
      await page.setViewportSize({ width: 1440, height: 900 })
      const backgroundRefresh = async () => {
        const reply = page.waitForResponse(
          (r) =>
            r.url() === origin + '/api' &&
            r.request().postDataJSON()?.op === 'state' &&
            r.request().postDataJSON()?.ifCurrent,
        )
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        return (await reply).json()
      }
      assert.deepEqual(await backgroundRefresh(), { unchanged: true })
      assert.throws(
        () => cli('request', 'test1', 'briefing', 'local', 'draft', 'write', 'document.md', '1'),
        (err) => err.status === 2,
      )
      const changed = await backgroundRefresh()
      assert.deepEqual(changed.tasks.map(t => t.spec.id), ['test1'])
      assert.equal(changed.taskOrder.length, 500)
      assert.equal(changed.inbox.incomplete, false)
      await overview.click()
      const age = page.locator('.queueitem .end small').first()
      await age.waitFor()
      const originalAge = await age.textContent()
      // A clock tick on an unchanged snapshot must still update relative times.
      await page.evaluate(() => {
        const now = Date.now
        Date.now = () => now() + 7200000
      })
      assert.deepEqual(await backgroundRefresh(), { unchanged: true })
      await page.waitForFunction(
        (old) => document.querySelector('.queueitem .end small')?.textContent !== old,
        originalAge,
      )
      assert.match(await age.textContent(), /h ago/)
      assert.deepEqual(errors, [])
      console.log(backend, 'warm project navigation ms', results)
    } finally {
      server.kill('SIGTERM')
      await page.close()
      await rm(dir, { recursive: true, force: true })
    }
  }
} finally {
  await browser.close()
}
