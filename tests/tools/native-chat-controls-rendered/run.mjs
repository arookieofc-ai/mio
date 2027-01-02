import { expect } from '@stablyai/playwright-test'
import {
  fixtureUrl,
  launchHiddenElectronFixture
} from '../rendered-fixture/hidden-electron-fixture.mjs'
import { realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import path from 'node:path'

expect(process.env.MIO_BACKGROUND_LAUNCH).toBe('1')
expect(process.env.MIO_DISABLE_MACOS_LOGIN_SHELL).toBe('1')
const home = realpathSync(process.env.HOME)
const realHome = userInfo().homedir
expect(realHome === home || realHome.startsWith(home + path.sep)).toBe(false)
for (const name of [
  'USERPROFILE',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'XDG_CACHE_HOME',
  'XDG_RUNTIME_DIR',
  'APPDATA',
  'LOCALAPPDATA',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'MIO_E2E_USER_DATA_DIR',
  'MIO_E2E_HOME_DIR'
]) {
  const directory = realpathSync(process.env[name])
  expect(directory === home || directory.startsWith(home + path.sep), name).toBe(true)
}
const reuse = process.argv[2]
const { app, output } = await launchHiddenElectronFixture({
  fixtureDir: import.meta.dirname,
  outputPrefix: 'native-chat-controls',
  reuseOutput: reuse,
  electronArgs: ['--password-store=basic', '--use-mock-keychain']
})
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const url = fixtureUrl(output).href
  const search = page.getByRole('search')
  const next = page.getByRole('button', { name: 'Next match', exact: true })
  async function openFind() {
    await page.goto(url)
    await page.getByRole('button', { name: 'Open Find', exact: true }).click()
    await page.getByRole('textbox', { name: 'Find in chat', exact: true }).fill('alpha')
    await expect(search).toContainText('1/2')
  }
  // Regression 1: occupied header clears Find and its ordinary Next action works.
  await openFind()
  const header = await page.locator('.pane-title-bar').boundingBox()
  const bar = await search.boundingBox()
  expect(Math.min(header.width, header.height, bar.width, bar.height)).toBeGreaterThan(0)
  expect(bar.y).toBeGreaterThan(header.y + header.height)
  await next.click()
  await expect(search).toContainText('2/2')
  // Regression 2: a keyboard-held label overlaps Next, but the actual click reaches Next.
  await openFind()
  await page.getByRole('textbox', { name: 'Find in chat', exact: true }).press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'Split Chat Right', exact: true })).toBeFocused()
  const label = page.locator('[data-slot="tooltip-content"][data-state="instant-open"]')
  await expect(label).toBeVisible()
  const probe = await label.evaluate((content) => {
    const button = document.querySelector('button[aria-label="Next match"]')
    const wrapper = content.closest('[data-radix-popper-content-wrapper]')
    const b = button.getBoundingClientRect(),
      c = content.getBoundingClientRect(),
      w = wrapper.getBoundingClientRect()
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2
    const covers = (r) =>
      r.width > 0 && r.height > 0 && x > r.left && x < r.right && y > r.top && y < r.bottom
    return {
      overlap: covers(c) && covers(w),
      content: getComputedStyle(content).pointerEvents,
      wrapper: getComputedStyle(wrapper).pointerEvents,
      hit: button.contains(document.elementFromPoint(x, y))
    }
  })
  expect(probe).toEqual({ overlap: true, content: 'none', wrapper: 'none', hit: true })
  await next.click()
  await expect(search).toContainText('2/2')
  expect(errors).toEqual([])
  const windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => [w.isVisible(), w.isFocused()])
  )
  expect(windows).toEqual([[false, false]])
  console.log(`PASS: native header geometry and tooltip pointer passage (${output})`)
} finally {
  await app.close()
}
