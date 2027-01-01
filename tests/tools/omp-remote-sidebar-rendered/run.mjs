import { expect } from '@stablyai/playwright-test'
import {
  fixtureUrl,
  launchHiddenElectronFixture
} from '../rendered-fixture/hidden-electron-fixture.mjs'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
if (process.env.MIO_BACKGROUND_LAUNCH !== '1') {
  throw new Error('Requires MIO_BACKGROUND_LAUNCH=1')
}
const { app, output } = await launchHiddenElectronFixture({
  fixtureDir: import.meta.dirname,
  outputPrefix: 'omp-remote-sidebar'
})
const report = {
  scope:
    'Production selector, row builder and compact sidebar rows; injected status with no tabs, then status removal. No live SSH/paired transport or full Mio shell.'
}
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  await page.goto(fixtureUrl(output).href)
  await expect(page.getByText('Paired OMP finished the change')).toBeVisible()
  await expect(page.getByText('SSH OMP finished the change')).toBeVisible()
  await expect(page.getByText('Local completed orphan')).toHaveCount(0)
  const cdp = await page.context().newCDPSession(page)
  const capture = async (name) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(output, `${name}.png`), Buffer.from(data, 'base64'))
  }
  await capture('remote-rows-before-tab-hydration')
  await page.evaluate(() => window.sidebarProof.retract())
  await expect(page.getByText('No agent activity')).toBeVisible()
  await expect(page.getByText('Paired OMP finished the change')).toHaveCount(0)
  await expect(page.getByText('SSH OMP finished the change')).toHaveCount(0)
  await capture('after-status-retraction')
  expect(errors).toEqual([])
  report.windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => ({
      visible: window.isVisible(),
      focused: window.isFocused()
    }))
  )
  expect(report.windows.every((window) => !window.visible && !window.focused)).toBe(true)
} finally {
  writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(`OMP sidebar evidence: ${output}`)
  await app.close()
}
