import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createDevelopmentRendererProbe } from './hidden-renderer-connection.mjs'
import {
  createHiddenGuestProbe,
  invoke,
  pressGuestLeftShift,
  releaseGuestLeftShift,
  writeGuestProbeEvidence
} from './hidden-guest-probe.mjs'

// Live Windows proof for Shift-held chords: Shift-held chords cross the bridge with the shift flag intact, so typing a capital between two Shift taps resets the shared double-tap detector instead of phantom-triggering it, while plain typing still lands in the guest unsuppressed. Refuses visible windows and foreign checkouts like the sibling checks.
const { root, connections, connectRenderer } = createDevelopmentRendererProbe()
const PORT = 19236
const PAGE_ID = `e2e-guest-shift-chord-${Date.now().toString(36)}`

// Why input focused: Shift+A must land as plain typing in a focused editable,
// mirroring a user typing a capital while the guest has focus.
const guestHtml = `<!doctype html><html><body><input id="f" value=""><script>document.getElementById("f").focus();</script></body></html>`

const { serve, prepareGuest, childEvaluate, childKey, closeGuest } = createHiddenGuestProbe({
  html: guestHtml,
  port: PORT,
  pageId: PAGE_ID
})

function step(message) {
  console.log(`[guest-shift-chord-check] ${message}`)
}

// Why one Shift tap, then Shift+A, then Shift tap: Electron feeds every guest
// key into the shared double-tap detector, so the chord must reset it; without
// the bridge the main window would see down/up/down/up and phantom-trigger.
async function tapShiftChordShift(page) {
  await pressGuestLeftShift(page, childKey)
  await releaseGuestLeftShift(page, childKey)
  await pressGuestLeftShift(page, childKey)
  await childKey(page, {
    type: 'keyDown',
    modifiers: 8,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65,
    text: 'A'
  })
  await childKey(page, {
    type: 'keyUp',
    modifiers: 8,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65
  })
  await releaseGuestLeftShift(page, childKey)
  await pressGuestLeftShift(page, childKey)
  await releaseGuestLeftShift(page, childKey)
}

let server
let page
try {
  server = await serve()
  page = await connectRenderer()
  await prepareGuest(page, root, step)
  await childEvaluate(
    page,
    `window.__shiftChordPrevented = []; document.addEventListener("keydown", (event) => window.__shiftChordPrevented.push(event.defaultPrevented), true);`
  )
  step('guest observer installed')

  // Probe arrays are per-file: the hidden renderer outlives runs, so a shared name would double-count stale listeners.
  await page.evaluate(() => {
    window.__guestShiftChordNativeFwd = []
    window.__guestShiftChordDispatchedFwd = []
    if (window.__guestShiftChordObserversInstalledV1) {
      return
    }
    window.__guestShiftChordObserversInstalledV1 = true
    void window.__TAURI__.event
      .listen('browser:guest-shortcut', (incident) =>
        window.__guestShiftChordNativeFwd.push({ ...incident.payload, at: Date.now() })
      )
      .catch(() => {})
    const record = (event) => {
      window.__guestShiftChordDispatchedFwd.push({
        type: event.type,
        key: event.key,
        code: event.code,
        shiftKey: event.shiftKey,
        at: Date.now()
      })
    }
    window.addEventListener('keydown', record, { capture: true })
    window.addEventListener('keyup', record, { capture: true })
  })
  step('main-window observers installed')

  await tapShiftChordShift(page)
  step('guest Shift, Shift+A, Shift played')
  if (!(await childEvaluate(page, 'document.getElementById("f").value.length > 0'))) {
    step('guest saw no typing, resending once')
    await tapShiftChordShift(page)
    step('sequence resent')
  }

  let native = []
  let dispatched = []
  for (let attempt = 0; attempt < 100; attempt++) {
    const seen = await page.evaluate(() => ({
      native: window.__guestShiftChordNativeFwd,
      dispatched: window.__guestShiftChordDispatchedFwd
    }))
    native = seen.native
    dispatched = seen.dispatched
    if (native.length >= 8 && dispatched.length >= 8) {
      break
    }
    await delay(100)
  }
  console.log(`[guest-shift-chord-check] native payloads: ${JSON.stringify(native)}`)
  console.log(`[guest-shift-chord-check] dispatched: ${JSON.stringify(dispatched)}`)
  const chordNative = native.filter((entry) => entry.code === 'KeyA')
  assert.ok(chordNative.length >= 2, 'The Shift-held chord never crossed the bridge.')
  assert.deepEqual(
    chordNative.slice(0, 2).map((entry) => entry.eventType),
    ['keydown', 'keyup'],
    'The Shift+A chord never bridged down/up in order.'
  )
  assert.ok(
    chordNative.every((entry) => entry.shiftKey === true),
    'The bridged chord lost its shift flag.'
  )
  step('Shift+A bridged down/up with the shift flag intact')
  const chordDispatched = dispatched.filter((entry) => entry.code === 'KeyA')
  assert.deepEqual(
    chordDispatched.slice(0, 2).map((entry) => entry.type),
    ['keydown', 'keyup'],
    'The Shift+A chord was never re-dispatched as window keyboard events.'
  )
  step('window re-dispatch carries the chord')
  // Why order: the shared detector processes the same ordered stream, so a
  // chord re-dispatched between the taps resets it like a local press.
  const kinds = dispatched.slice(0, 8).map((entry) => `${entry.type}:${entry.code}`)
  assert.ok(
    kinds.indexOf('keydown:KeyA') > kinds.indexOf('keyup:ShiftLeft') &&
      kinds.lastIndexOf('keyup:ShiftLeft') > kinds.indexOf('keyup:KeyA'),
    `The chord was not ordered between the taps: ${kinds.join(',')}.`
  )
  step('chord ordered between the taps, no phantom double-tap')
  // Why typing: the chord is plain typing in the guest; only handled app
  // chords may preventDefault, so the capital must still land.
  const guestState = await childEvaluate(
    page,
    '({value: document.getElementById("f").value, prevented: window.__shiftChordPrevented})'
  )
  console.log(`[guest-shift-chord-check] guest state: ${JSON.stringify(guestState)}`)
  assert.ok(guestState.prevented.length > 0, 'The guest never saw the chord keydown.')
  assert.ok(
    guestState.prevented.every((prevented) => prevented === false),
    'An unhandled Shift+A chord was preventDefaulted in the guest.'
  )
  assert.ok(guestState.value.includes('A'), 'Typing the capital never landed in the guest.')
  step('plain typing still lands in the guest')

  await invoke(page, 'mio_browser_close', { browserPageId: PAGE_ID })
  await writeGuestProbeEvidence(root, 'tauri-guest-shift-chord-check-latest.json', {
    native,
    dispatched,
    guestState
  })
  step('evidence written, page closed')
} finally {
  await closeGuest(page, connections, server)
}
console.log('[guest-shift-chord-check] passed')
