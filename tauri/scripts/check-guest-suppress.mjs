import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createDevelopmentRendererProbe } from './hidden-renderer-connection.mjs'
import { createHiddenGuestProbe, invoke, writeGuestProbeEvidence } from './hidden-guest-probe.mjs'

// Live Windows proof for guest suppression of handled chords: the main renderer publishes the live keybinding-registry chord set, Rust pushes it into every guest page load and re-pushes it into all live guests whenever the set changes, and the guest init script preventDefaults handled chords. Live registry updates reach the sitting page without reload, and unhandled chords are left alone. Refuses visible windows and foreign checkouts like the sibling checks.
const { root, connections, connectRenderer } = createDevelopmentRendererProbe()
const PORT = 19232
const PAGE_ID = `e2e-guest-suppress-${Date.now().toString(36)}`

// Why contentEditable + input: suppression only matters where the guest has a
// default key handling to suppress; a bare button proves nothing.
const guestHtml = `<!doctype html><html><body><div id="ed" contenteditable="true">hello</div><input id="f" value="world"><script>document.getElementById("f").focus();</script></body></html>`

const { serve, prepareGuest, childEvaluate, pressCtrlChord, closeGuest } = createHiddenGuestProbe({
  html: guestHtml,
  port: PORT,
  pageId: PAGE_ID
})

function step(message) {
  console.log(`[guest-suppress-check] ${message}`)
}

let server
let page
try {
  server = await serve()
  page = await connectRenderer()
  await prepareGuest(page, root, step)

  // Why after init: capture listeners run in registration order, so recording
  // here observes defaultPrevented as the init script left it.
  await childEvaluate(
    page,
    `window.__suppressSeen = []; document.addEventListener("keydown", (event) => window.__suppressSeen.push({ key: event.key, code: event.code, prevented: event.defaultPrevented }), true);`
  )
  const recorder = await childEvaluate(page, 'Array.isArray(window.__suppressSeen)')
  assert.equal(recorder, true, 'The guest suppression recorder never installed.')
  step('guest recorder installed')

  // The live set is published by the App hook; read it instead of hardcoding.
  const chords = await invoke(page, 'mio_browser_get_handled_shortcuts', {})
  assert.ok(
    Array.isArray(chords) && chords.length > 0,
    'The handled set is empty; the App hook may not be mounted.'
  )
  step(`live handled set has ${chords.length} chords`)
  const boundMatch = chords.find((chord) => /^c:1000:Key[A-Z]$/.test(chord))
  assert.ok(boundMatch, 'No Ctrl+letter chord in the live set to test suppression against.')
  const boundLetter = boundMatch.slice('c:1000:Key'.length)
  const unboundLetter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    .split('')
    .find(
      (letter) => !chords.includes(`c:1000:Key${letter}`) && !chords.includes(`k:1000:${letter}`)
    )
  assert.ok(
    unboundLetter,
    'Every Ctrl+letter chord is handled; nothing left to test the negative case.'
  )
  step(`bound=${boundLetter} unbound=${unboundLetter}`)

  // Probe arrays are per-file: the hidden renderer outlives runs, so a shared name would double-count stale listeners.
  await page.evaluate(() => {
    window.__guestSuppressNative = []
    if (window.__guestSuppressObserverInstalledV2) {
      return
    }
    window.__guestSuppressObserverInstalledV2 = true
    void window.__TAURI__.event
      .listen('browser:guest-shortcut', (incident) =>
        window.__guestSuppressNative.push(incident.payload)
      )
      .catch(() => {})
  })
  step('main-window observers installed')

  async function bridgeCount() {
    const native = await page.evaluate(() => window.__guestSuppressNative ?? [])
    return native.length
  }

  async function pressAndWaitLetter(letter) {
    const before = await childEvaluate(page, 'window.__suppressSeen.length')
    await pressCtrlChord(page, letter)
    let record
    for (let attempt = 0; attempt < 100; attempt++) {
      const seen = await childEvaluate(page, 'window.__suppressSeen')
      if (Array.isArray(seen) && seen.length > before) {
        record = seen.at(-1)
        break
      }
      await delay(100)
    }
    return record
  }

  const boundRecord = await pressAndWaitLetter(boundLetter)
  assert.ok(boundRecord, 'The bound chord never reached the guest recorder.')
  assert.equal(
    boundRecord.prevented,
    true,
    `Bound Ctrl+${boundLetter} was not suppressed in the guest.`
  )
  step(`bound Ctrl+${boundLetter} suppressed`)
  const bridgedAfterBound = await bridgeCount()
  assert.ok(bridgedAfterBound >= 2, 'The bound chord never bridged to the main window.')
  step('bound chord still bridged')

  const unboundRecord = await pressAndWaitLetter(unboundLetter)
  assert.ok(unboundRecord, 'The unbound chord never reached the guest recorder.')
  assert.equal(
    unboundRecord.prevented,
    false,
    `Unbound Ctrl+${unboundLetter} was wrongly suppressed in the guest.`
  )
  step(`unbound Ctrl+${unboundLetter} left alone`)
  const bridgedAfterUnbound = await bridgeCount()
  assert.ok(
    bridgedAfterUnbound > bridgedAfterBound,
    'The unbound chord never bridged to the main window.'
  )
  step('unbound chord still bridged')

  // Live update: a registry change must reach the sitting page without reload.
  const added = [`c:1000:Key${unboundLetter}`, `k:1000:${unboundLetter}`]
  await invoke(page, 'mio_browser_set_handled_shortcuts', { chords: [...chords, ...added] })
  await delay(500)
  const liveRecord = await pressAndWaitLetter(unboundLetter)
  assert.ok(liveRecord, 'The live-updated chord never reached the guest recorder.')
  assert.equal(
    liveRecord.prevented,
    true,
    `Ctrl+${unboundLetter} was not suppressed after the live set update.`
  )
  step(`live update suppresses Ctrl+${unboundLetter} without reload`)

  // Restore the published set so later runs start from the registry truth.
  await invoke(page, 'mio_browser_set_handled_shortcuts', { chords })
  await delay(500)
  const restoredRecord = await pressAndWaitLetter(unboundLetter)
  assert.ok(restoredRecord, 'The restored chord never reached the guest recorder.')
  assert.equal(
    restoredRecord.prevented,
    false,
    `Ctrl+${unboundLetter} stayed suppressed after the set was restored.`
  )
  step('restored set leaves the chord alone again')

  await invoke(page, 'mio_browser_close', { browserPageId: PAGE_ID })
  await writeGuestProbeEvidence(root, 'tauri-guest-suppress-check-latest.json', {
    chords: chords.length,
    boundLetter,
    unboundLetter,
    boundRecord,
    unboundRecord
  })
  step('evidence written, page closed')
} finally {
  await closeGuest(page, connections, server)
}
