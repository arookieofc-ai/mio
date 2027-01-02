import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { superviseRuntime } from './runtime-supervisor.mjs'

function fixture() {
  const child = new EventEmitter()
  child.connected = true
  let disconnects = 0
  child.disconnect = () => {
    disconnects++
    child.connected = false
  }
  const input = new PassThrough()
  const owner = new EventEmitter()
  owner.stdout = new PassThrough()
  let spec
  superviseRuntime({
    entry: '/runtime/miod.js',
    input,
    owner,
    spawn: (value) => {
      spec = value
      return child
    }
  })
  return { child, input, owner, spec, disconnects: () => disconnects }
}

test('starts Node with the existing IPC ownership contract, not Electron', () => {
  const f = fixture()
  assert.equal(f.spec.program, process.execPath)
  assert.equal(f.spec.env.MIO_BUNDLED_LAUNCHER_CHANNEL, '1')
  assert.equal(f.spec.detached, true)
  assert.equal(f.spec.stdio[3], 'ipc')
  assert.deepEqual(f.spec.args, ['/runtime/miod.js', '--json'])
  f.child.emit('exit', 0)
})

for (const event of ['end', 'error', 'data']) {
  test(`owner pipe ${event} disconnects only the owned runtime exactly once`, () => {
    const f = fixture()
    f.input.emit(event, event === 'error' ? new Error('closed') : Buffer.from('stop\n'))
    f.owner.emit('SIGTERM')
    assert.equal(f.disconnects(), 1)
    f.child.emit('exit', 0)
    assert.equal(f.owner.listenerCount('SIGTERM'), 0)
    assert.equal(f.input.listenerCount('end'), 0)
    assert.equal(f.owner.exitCode, 0)
  })
}

test('reports abnormal child exit instead of retaining stale readiness', () => {
  const f = fixture()
  f.child.emit('exit', null)
  assert.equal(f.owner.exitCode, 1)
  assert.equal(f.disconnects(), 0)
})

test('reassembles split pipe requests and preserves newline-delimited replies', () => {
  const f = fixture()
  const request = { type: 'mio_desktop_pairing_request', id: 7, request: { action: 'interfaces' } }
  const frame = JSON.stringify(request)
  let received
  f.child.send = (message, callback) => {
    received = message
    callback()
  }
  f.input.write(frame.slice(0, 15))
  assert.equal(received, undefined)
  f.input.write(`${frame.slice(15)}\n`)
  assert.deepEqual(received, request)
  const reply = { type: 'mio_desktop_pairing_reply', id: 7, ok: true, value: { interfaces: [] } }
  f.child.emit('message', reply)
  const response = f.owner.stdout.read().toString()
  assert.equal(response.at(-1), '\n')
  assert.deepEqual(JSON.parse(response), reply)
  f.child.emit('exit', 0)
})

test('forwards background window open requests from miod to the Tauri shell', () => {
  const f = fixture()
  const frame = { type: 'mio_desktop_open_window_in_background' }
  f.child.emit('message', frame)
  const forwarded = f.owner.stdout.read().toString()
  assert.equal(forwarded.at(-1), '\n')
  assert.deepEqual(JSON.parse(forwarded), frame)
  f.child.emit('exit', 0)
})
