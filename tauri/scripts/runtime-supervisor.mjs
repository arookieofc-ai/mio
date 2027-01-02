import { spawnProcess } from '@mio/process-host'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { validateGuiIsolationEnvironment } from './gui-isolation-environment.mjs'

// Reuse miod's launcher-disconnect contract; never terminate the persistent PTY daemon.
export function superviseRuntime({
  entry,
  input,
  owner = process,
  spawn = spawnProcess,
  environment = process.env
}) {
  validateGuiIsolationEnvironment(environment)
  // Desktop starts locally and widens after pairing. An explicit bind stays pinned.
  const bindHost = environment.MIO_RUNTIME_BIND_HOST
  const child = spawn({
    program: process.execPath,
    args: [entry, ...(bindHost ? ['--bind', bindHost] : []), '--json'],
    env: { ...environment, MIO_BUNDLED_LAUNCHER_CHANNEL: '1', MIO_TAURI_DESKTOP_LAUNCHER: '1' },
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc']
  })
  let stopping = false
  const stop = () => {
    if (stopping) {
      return
    }
    stopping = true
    if (child.connected) {
      child.disconnect()
    }
  }
  const requests = createInterface({ input, terminal: false, crlfDelay: Infinity })
  const receive = (line) => {
    if (line === 'stop') {
      stop()
      return
    }
    if (!child.connected || line.length > 4 * 1024 * 1024) {
      return
    }
    let frame
    try {
      frame = JSON.parse(line)
    } catch {
      return
    }
    if (
      (frame?.type === 'mio_desktop_pairing_request' && line.length <= 32 * 1024) ||
      frame?.type === 'mio_desktop_browser_profile_reply'
    ) {
      child.send(frame, () => {})
    }
  }
  const reply = (frame) => {
    if (
      frame?.type === 'mio_desktop_pairing_reply' ||
      frame?.type === 'mio_desktop_relay_status' ||
      frame?.type === 'mio_desktop_auth_progress' ||
      frame?.type === 'mio_desktop_auth_changed' ||
      frame?.type === 'mio_desktop_browser_profile_request' ||
      frame?.type === 'mio_desktop_mobile_devices_changed' ||
      frame?.type === 'mio_desktop_owner_notice' ||
      frame?.type === 'mio_desktop_open_window_in_background'
    ) {
      owner.stdout.write(`${JSON.stringify(frame)}\n`)
    }
  }
  const cleanup = () => {
    requests.off('line', receive)
    requests.off('close', stop)
    requests.off('error', stop)
    requests.close()
    child.off('message', reply)
    owner.off('SIGINT', stop)
    owner.off('SIGTERM', stop)
    input.pause()
  }
  requests.on('line', receive)
  requests.on('close', stop)
  requests.on('error', stop)
  child.on('message', reply)
  owner.on('SIGINT', stop)
  owner.on('SIGTERM', stop)
  child.once('error', () => {
    cleanup()
    console.error('[tauri] Could not launch the Node runtime.')
    owner.exitCode = 1
  })
  child.once('exit', (code) => {
    cleanup()
    owner.exitCode = code ?? 1
  })
  input.resume()
  return child
}

// Why realpathSync: Node reports import.meta.url with the filesystem-resolved
// path (junctions/symlinks followed), while argv[1] keeps the spelling used at
// spawn. Canonicalizing both keeps the entry guard correct under either.
if (
  process.argv[1] &&
  realpathSync(new URL(import.meta.url)) === realpathSync(resolve(process.argv[1]))
) {
  if (!process.argv[2]) {
    throw new Error('An miod server entry is required.')
  }
  superviseRuntime({ entry: resolve(process.argv[2]), input: process.stdin })
}
