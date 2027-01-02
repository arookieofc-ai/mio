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
  outputPrefix: 'omp-picker-search'
})
const report = {
  scope:
    'Production AgentCombobox and agent catalog in hidden Electron; supplied available agents, no PATH detection or terminal launch.'
}
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  const baseline = process.env.MIO_OMP_PICKER_BASELINE === '1'
  const url = fixtureUrl(output)
  if (baseline) {
    url.searchParams.set('baseline', '1')
  }
  await page.goto(url.href)
  await page.locator('button[role=combobox]').click()
  const search = page.getByPlaceholder('Search agents...')
  await search.fill('oh-my-pi')
  await expect(
    baseline
      ? page.getByText('No agents match your search.')
      : page.getByRole('option', { name: 'OMP', exact: true })
  ).toBeVisible()
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => {}))
    )
  })
  const cdp = await page.context().newCDPSession(page)
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(
    path.join(output, baseline ? 'before.png' : 'after.png'),
    Buffer.from(data, 'base64')
  )
  if (!baseline) {
    await page.getByRole('option', { name: 'OMP', exact: true }).click()
    await expect(page.getByText('Selected agent: omp', { exact: true })).toBeVisible()
    await expect(search).toBeHidden()
    await page.locator('button[role=combobox]').click()
    await search.fill('oh my pi')
    await expect(page.getByRole('option', { name: 'OMP', exact: true })).toBeVisible()
  }
  report.baseline = baseline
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
  console.log(`OMP picker search evidence: ${output}`)
  await app.close()
}
