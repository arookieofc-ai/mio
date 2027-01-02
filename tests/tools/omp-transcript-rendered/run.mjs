import { expect } from '@stablyai/playwright-test'
import {
  fixtureUrl,
  launchHiddenElectronFixture
} from '../rendered-fixture/hidden-electron-fixture.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

if (process.env.MIO_BACKGROUND_LAUNCH !== '1' || !process.argv[2]) {
  throw new Error('Requires MIO_BACKGROUND_LAUNCH=1 and the runtime smoke JSON path')
}
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'))
if (!Array.isArray(data.transcripts) || data.transcripts.length !== 4) {
  throw new Error('Expected four actual OMP transcript reader results')
}
const { app, output } = await launchHiddenElectronFixture({
  fixtureDir: import.meta.dirname,
  outputPrefix: 'omp-transcript',
  define: { __TRANSCRIPT_PROOF__: JSON.stringify(data) }
})
const report = {
  scope:
    'Production desktop message list renders actual OMP SessionManager transcripts read through Mio; hidden Electron fixture, no full shell or model turn.',
  results: []
}
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const cdp = await page.context().newCDPSession(page)
  for (const [index, transcript] of data.transcripts.entries()) {
    await page.goto(`${fixtureUrl(output).href}?index=${index}`)
    await expect(
      page.getByText(`Transcript proof ${transcript.kind} ${transcript.phase}`, { exact: true })
    ).toBeVisible()
    const { data: png } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(
      path.join(output, `${transcript.kind}-${transcript.phase}.png`),
      Buffer.from(png, 'base64')
    )
    report.results.push({
      producer: transcript.kind,
      phase: transcript.phase,
      messages: transcript.messages.length,
      rendered: true
    })
  }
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
  console.log(`OMP transcript evidence: ${output}`)
  await app.close()
}
