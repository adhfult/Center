// Synthetic workspace only. axe runs in the browser test, never in the app.
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
process.chdir(import.meta.dirname)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
})
const server = spawn('python3', ['-B', 'server.py', '--port', '0', '--demo'])
const failures = []
try {
  const url = (await once(server.stdout, 'data'))[0].toString().match(/http:\/\/127.0.0.1:\d+/)[0]
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  await page.addInitScript({ path: resolve('node_modules/axe-core/axe.min.js') })
  await page.goto(url)
  await page.locator('main h1').waitFor()
  // Tab past the menu, move to content after a route change, and cycle in
  // the mobile drawer without reaching the background or losing focus.
  const focused = (selector) => page.locator(selector + ':focus').waitFor()
  await page.keyboard.press('Tab')
  await focused('.skipLink')
  await page.keyboard.press('Enter')
  await focused('h1')
  await page.keyboard.press('Tab')
  await focused('main .refresh')
  await page.setViewportSize({ width: 360, height: 900 })
  const menu = page.getByLabel('Open menu')
  await menu.click()
  await focused('[aria-label="Close menu"]')
  await page.keyboard.press('Shift+Tab')
  await focused('[aria-label="Workspace details"]')
  await page.keyboard.press('Tab')
  await focused('[aria-label="Close menu"]')
  await page.keyboard.press('Escape')
  await focused('[aria-label="Open menu"]')
  await page.keyboard.press('Enter')
  await page.getByRole('link', { name: 'Projects', exact: true }).click()
  await focused('h1')
  assert.equal(await page.locator('h1').innerText(), 'Projects')
  await page.keyboard.press('Control+k')
  await page.locator('input[aria-label="Search workspace"]').fill('NoSuchExample12345')
  await page.getByRole('status').filter({ hasText: 'No matches' }).waitFor()
  await page.keyboard.press('Escape')
  await focused('h1')
  const screens = await page
    .locator('nav a')
    .evaluateAll((links) => links.map((a) => [a.hash, a.ariaLabel]))
  assert.equal(screens.length, 13)
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 })
    for (const theme of ['light', 'dark']) {
      if ((await page.locator('html').getAttribute('data-theme')) !== theme)
        await page.getByLabel('Switch to ' + theme + ' mode').click()
      const scan = async (name) => {
        const findings = await page.evaluate(async () => {
          const result = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
          })
          return result.violations.map((v) => [
            v.id,
            v.nodes.length,
            v.nodes[0].target,
            v.nodes[0].failureSummary,
          ])
        })
        for (const f of findings) {
          console.log(JSON.stringify([width, theme, name, ...f]))
          failures.push(f[0])
        }
      }
      for (const [hash, name] of screens) {
        await page.goto(url + '/' + hash)
        await page.getByRole('heading', { level: 1, name, exact: true }).waitFor()
        await page.evaluate(() => document.fonts.ready)
        await scan(name)
      }
      await page.getByLabel('Workspace settings', { exact: true }).click()
      await page.getByText('Backups and recovery', { exact: true }).click()
      await page.locator('.recoveryBody[aria-busy=false]').waitFor()
      await scan('Recovery')
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      console.log(width, theme, 'scanned', screens.length, 'pages and recovery')
    }
  }
  assert.deepEqual([...new Set(failures)], [])
} finally {
  server.kill('SIGTERM')
  await browser.close()
}
