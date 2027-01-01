import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createDevelopmentRendererProbe } from './hidden-renderer-connection.mjs'
import { createHiddenGuestProbe, invoke, writeGuestProbeEvidence } from './hidden-guest-probe.mjs'

// Live Windows proof for agent-marked guest input: automation key/text input marks the page so injected keys still reach the page but never bridge to the main window and never run app shortcuts, and physical keys bridge again once the mark ends. Refuses visible windows and foreign checkouts like the sibling checks.
const { root, connections, connectRenderer } = createDevelopmentRendererProbe()
const PORT = 19235
const PAGE_ID = `e2e-guest-agent-${Date.now().toString(36)}`
const guestHtml = `<!doctype html><html><body><input id="f" value=""><script>document.getElementById("f").focus();</script></body></html>`

const { serve, prepareGuest, childEvaluate, pressCtrlChord, closeGuest } = createHiddenGuestProbe({
  html: guestHtml,
  port: PORT,
  pageId: PAGE_ID,
  awaitEvaluation: true
})

function step(message) {
  console.log(`[guest-agent-check] ${message}`)
}

let server
let page
try {
  server = await serve()
  page = await connectRenderer()
  await prepareGuest(page, root, step)

  // Probe arrays are per-file: the hidden renderer outlives runs, so a shared name would double-count stale listeners.
  await childEvaluate(
    page,
    `window.__agentSeen = []; document.addEventListener("keydown", (event) => window.__agentSeen.push(event.code), true);`
  )
  await page.evaluate(() => {
    window.__guestAgentNative = []
    if (window.__guestAgentObserverInstalled) {
      return
    }
    window.__guestAgentObserverInstalled = true
    void window.__TAURI__.event
      .listen('browser:guest-shortcut', (incident) =>
        window.__guestAgentNative.push(incident.payload)
      )
      .catch(() => {})
  })
  step('observers installed')

  const chords = await invoke(page, 'mio_browser_get_handled_shortcuts', {})
  const boundMatch = chords.find((chord) => /^c:1000:Key[A-Z]$/.test(chord))
  assert.ok(boundMatch, 'No Ctrl+letter chord in the live set to test against.')
  const letter = boundMatch.slice('c:1000:Key'.length)
  step(`agent chord=Ctrl+${letter}`)

  async function guestCount() {
    const seen = await childEvaluate(page, 'window.__agentSeen')
    return Array.isArray(seen) ? seen.length : -1
  }

  async function bridgeCount() {
    const native = await page.evaluate(() => window.__guestAgentNative ?? [])
    return native.length
  }

  // Agent-marked: the page still receives the key, the app never sees it.
  await invoke(page, 'mio_browser_agent_input_begin', { browserPageId: PAGE_ID })
  const seenBefore = await guestCount()
  const bridgedBefore = await bridgeCount()
  await pressCtrlChord(page, letter)
  let agentSeen = -1
  for (let attempt = 0; attempt < 100; attempt++) {
    agentSeen = await guestCount()
    if (agentSeen > seenBefore) {
      break
    }
    await delay(100)
  }
  assert.ok(agentSeen > seenBefore, 'The agent key never reached the page.')
  await delay(800)
  assert.equal(
    await bridgeCount(),
    bridgedBefore,
    'An agent-injected key bridged to the main window.'
  )
  step('agent key reached the page but never bridged')
  await invoke(page, 'mio_browser_agent_input_end', { browserPageId: PAGE_ID })

  // Unmarked again: the same chord bridges (grace expiry is covered by unit test timing).
  await delay(800)
  const bridgedAfterEnd = await bridgeCount()
  await pressCtrlChord(page, letter)
  let bridged = bridgedAfterEnd
  for (let attempt = 0; attempt < 100; attempt++) {
    bridged = await bridgeCount()
    if (bridged > bridgedAfterEnd) {
      break
    }
    await delay(100)
  }
  assert.ok(bridged > bridgedAfterEnd, 'The physical key never bridged after the agent mark ended.')
  step('physical key bridges again after end')

  await invoke(page, 'mio_browser_close', { browserPageId: PAGE_ID })
  await writeGuestProbeEvidence(root, 'tauri-guest-agent-check-latest.json', {
    letter,
    agentSeen,
    bridged
  })
  step('evidence written, page closed')
} finally {
  await closeGuest(page, connections, server)
}
