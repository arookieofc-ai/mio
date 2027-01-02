import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { assertReadyHidden } from './hidden-renderer-connection.mjs'
import { serveProbeHttp } from './hidden-probe-http-server.mjs'

const HOST = '127.0.0.1'

export async function invoke(page, command, args) {
  return page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, { args }),
    { command, args }
  )
}

export async function writeGuestProbeEvidence(root, filename, evidence) {
  const cache = join(root, '.cache')
  await mkdir(cache, { recursive: true })
  await writeFile(join(cache, filename), JSON.stringify(evidence, null, 2))
}

export function pressGuestLeftShift(page, childKey) {
  return childKey(page, {
    type: 'keyDown',
    modifiers: 8,
    key: 'Shift',
    code: 'ShiftLeft',
    windowsVirtualKeyCode: 16
  })
}

export function releaseGuestLeftShift(page, childKey) {
  return childKey(page, {
    type: 'keyUp',
    key: 'Shift',
    code: 'ShiftLeft',
    windowsVirtualKeyCode: 16
  })
}

export function createHiddenGuestProbe({ html, port, pageId, awaitEvaluation = false }) {
  function serve() {
    return serveProbeHttp(HOST, port, (_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end(html)
    })
  }

  async function openGuest(page, step) {
    try {
      await invoke(page, 'mio_browser_close', { browserPageId: pageId })
    } catch {
      // A run can begin without a stale page.
    }
    await invoke(page, 'mio_browser_create', {
      browserPageId: pageId,
      bounds: { x: 0, y: 0, width: 800, height: 600 },
      visible: false
    })
    step('child webview created')
    await invoke(page, 'mio_browser_navigate', {
      browserPageId: pageId,
      url: `http://${HOST}:${port}/`
    })
  }

  async function childEvaluate(page, expression) {
    const reply = await invoke(page, 'mio_browser_cdp', {
      browserPageId: pageId,
      method: 'Runtime.evaluate',
      params: {
        expression,
        returnByValue: true,
        ...(awaitEvaluation ? { awaitPromise: true } : {})
      }
    })
    return reply?.result?.value
  }

  async function childKey(page, params) {
    await invoke(page, 'mio_browser_cdp', {
      browserPageId: pageId,
      method: 'Input.dispatchKeyEvent',
      params
    })
  }

  async function pressCtrlChord(page, key) {
    const control = { key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17 }
    const upper = key.toUpperCase()
    const chord =
      key === 'Tab'
        ? { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }
        : {
            key: key.toLowerCase(),
            code: `Key${upper}`,
            windowsVirtualKeyCode: upper.charCodeAt(0)
          }
    await childKey(page, { type: 'keyDown', ...control })
    await childKey(page, { type: 'keyDown', modifiers: 2, ...chord })
    await childKey(page, { type: 'keyUp', modifiers: 2, ...chord })
    await childKey(page, { type: 'keyUp', ...control })
  }

  async function closeGuest(page, connections, server) {
    try {
      if (page && pageId) {
        await invoke(page, 'mio_browser_close', { browserPageId: pageId }).catch(() => {})
      }
    } catch {
      // Best effort cleanup.
    }
    for (const browser of connections) {
      await browser.close().catch(() => {})
    }
    if (server) {
      server.destroySockets()
      await new Promise((fulfill) => server.close(() => fulfill()))
    }
  }

  async function prepareGuest(page, root, step) {
    await assertReadyHidden(page, root)
    step('renderer ready and hidden')
    await openGuest(page, step)
    step('navigated to guest page')

    let installed = false
    for (let attempt = 0; attempt < 100; attempt++) {
      installed = await childEvaluate(page, 'window.__mioGuestShortcutInstalled === true')
      if (installed) {
        break
      }
      await delay(100)
    }
    assert.equal(installed, true, 'The guest shortcut init script never ran.')
    step('guest init script installed')
  }

  return { serve, openGuest, prepareGuest, childEvaluate, childKey, pressCtrlChord, closeGuest }
}
