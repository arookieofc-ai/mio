import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createDevelopmentRendererProbe } from './hidden-renderer-connection.mjs'
import { createHiddenGuestProbe, invoke, writeGuestProbeEvidence } from './hidden-guest-probe.mjs'

// Live Windows proof for the guest-held Ctrl+Tab switcher: the guest arms the shared tab switcher on a real Ctrl+Tab keydown inside a focused editable, the Ctrl-held Tab release bridges to the main window, and Control release arrives as a commit that synthesizes a Control keyup so the shared overlay cannot strand. Refuses visible windows and foreign checkouts like the sibling checks.
const { root, connections, connectRenderer } = createDevelopmentRendererProbe()
const PORT = 19233
const PAGE_ID = `e2e-guest-ctrl-tab-${Date.now().toString(36)}`

// Why contentEditable + input: the guest script arms the switcher on a real
// Ctrl+Tab keydown inside a focused editable, mirroring normal use.
const guestHtml = `<!doctype html><html><body><div id="ed" contenteditable="true">hello</div><input id="f" value="world"><script>document.getElementById("f").focus();</script></body></html>`

const { serve, prepareGuest, childEvaluate, pressCtrlChord, closeGuest } = createHiddenGuestProbe({
  html: guestHtml,
  port: PORT,
  pageId: PAGE_ID
})

function step(message) {
  console.log(`[guest-ctrl-tab-check] ${message}`)
}

let server
let page
try {
  server = await serve()
  page = await connectRenderer()
  await prepareGuest(page, root, step)

  // Probe arrays are per-file: the hidden renderer outlives runs, so a shared name would double-count stale listeners.
  await page.evaluate(() => {
    window.__guestCtrlTabNativeFwd = []
    window.__guestCtrlTabCommitFwd = []
    window.__guestCtrlTabDispatchedFwd = []
    if (window.__guestCtrlTabObserversInstalledV2) {
      return
    }
    window.__guestCtrlTabObserversInstalledV2 = true
    void window.__TAURI__.event
      .listen('browser:guest-shortcut', (incident) =>
        window.__guestCtrlTabNativeFwd.push(incident.payload)
      )
      .catch(() => {})
    void window.__TAURI__.event
      .listen('browser:guest-ctrl-tab-commit', (incident) =>
        window.__guestCtrlTabCommitFwd.push(incident.payload)
      )
      .catch(() => {})
    window.addEventListener(
      'keyup',
      (event) =>
        window.__guestCtrlTabDispatchedFwd.push({
          type: event.type,
          key: event.key,
          code: event.code
        }),
      { capture: true }
    )
  })
  await childEvaluate(
    page,
    `window.__ctrlTabSeenDown = 0; window.__ctrlTabSeenUp = 0; document.addEventListener("keydown", () => window.__ctrlTabSeenDown++, true); document.addEventListener("keyup", () => window.__ctrlTabSeenUp++, true);`
  )
  step('guest counters installed')
  step('main-window observers installed')

  await pressCtrlChord(page, 'Tab')
  step('guest Ctrl+Tab pressed and Control released')
  console.log(
    `[guest-ctrl-tab-check] guest counters: ${JSON.stringify(await childEvaluate(page, '({seenDown: window.__ctrlTabSeenDown, seenUp: window.__ctrlTabSeenUp})'))}`
  )
  // Why resend: a fresh hidden child sometimes swallows the first trusted
  // sequence before its input pipeline is warm; the sibling shortcut probe
  // resends once for the same reason.
  if (!(await childEvaluate(page, 'window.__ctrlTabSeenDown + window.__ctrlTabSeenUp > 0'))) {
    step('guest saw no keys, resending once')
    await pressCtrlChord(page, 'Tab')
    step('guest Ctrl+Tab resent')
  }

  let native = []
  let commit = []
  let dispatched = []
  for (let attempt = 0; attempt < 100; attempt++) {
    const seen = await page.evaluate(() => ({
      native: window.__guestCtrlTabNativeFwd,
      commit: window.__guestCtrlTabCommitFwd,
      dispatched: window.__guestCtrlTabDispatchedFwd
    }))
    native = seen.native
    commit = seen.commit
    dispatched = seen.dispatched
    if (native.length >= 1 && commit.length >= 1 && dispatched.length >= 1) {
      break
    }
    await delay(100)
  }
  console.log(`[guest-ctrl-tab-check] native payloads: ${JSON.stringify(native)}`)
  console.log(`[guest-ctrl-tab-check] commit payloads: ${JSON.stringify(commit)}`)
  console.log(`[guest-ctrl-tab-check] dispatched: ${JSON.stringify(dispatched)}`)
  const nativeChords = native.map((entry) => [
    entry.eventType,
    entry.key,
    entry.code,
    entry.ctrlKey
  ])
  assert.ok(
    nativeChords.some(
      (row) => JSON.stringify(row) === JSON.stringify(['keyup', 'Tab', 'Tab', true])
    ),
    'No guest Ctrl-held Tab release reached the main window.'
  )
  step('switcher Tab bridged to the main window')
  assert.ok(commit.length >= 1, 'No guest Ctrl+Tab commit reached the main window.')
  // Why keyup, not keydown: the host may consume the Ctrl+Tab keydown as an
  // accelerator before it reaches the page; the Ctrl-held Tab keyup is what
  // still bridges and arms the switcher.
  assert.equal(commit[0]?.browserPageId, PAGE_ID, 'The commit carried the wrong page id.')
  step('Control release arrived as a commit')
  const controlReleases = dispatched.filter(
    (entry) => entry.type === 'keyup' && entry.key === 'Control'
  )
  assert.ok(
    controlReleases.length >= 1,
    'The commit never synthesized a Control keyup on the window.'
  )
  step('synthetic Control keyup dispatched so the overlay commits')

  await invoke(page, 'mio_browser_close', { browserPageId: PAGE_ID })
  await writeGuestProbeEvidence(root, 'tauri-guest-ctrl-tab-check-latest.json', {
    native,
    commit,
    dispatched
  })
  step('evidence written, page closed')
} finally {
  await closeGuest(page, connections, server)
}
console.log('[guest-ctrl-tab-check] passed')
