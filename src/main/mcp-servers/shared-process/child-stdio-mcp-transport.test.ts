import { once } from 'node:events'
import { spawnProcess } from '@mio/process-host'
import { expect, it } from 'vitest'
import { ChildStdioMcpTransport } from './child-stdio-mcp-transport'

function spawnNode(script: string) {
  const child = spawnProcess({
    program: process.env.MIO_TEST_NODE_EXECUTABLE ?? process.execPath,
    args: ['-e', script],
    stdio: 'pipe',
    timeoutMs: null
  })
  child.stderr.resume()
  return child
}

it('rejects a backpressured send when the child exits without reading it', async () => {
  const child = spawnNode("process.stdout.write('ready\\n'); setInterval(() => {}, 1000)")
  const ready = once(child.stdout, 'data')
  const closed = once(child, 'close')
  const transport = new ChildStdioMcpTransport(child)
  await transport.start()
  try {
    await ready
    const sent = transport.send({
      jsonrpc: '2.0',
      method: 'notifications/test',
      params: { text: 'x'.repeat(8 * 1024 * 1024) }
    })
    child.kill('SIGKILL')
    await expect(sent).rejects.toBeInstanceOf(Error)
  } finally {
    child.kill('SIGKILL')
    await closed
  }
})

it('closes once when the child ends its stdout and keeps running', async () => {
  const child = spawnNode("process.stdout.write('ready\\n'); setInterval(() => {}, 1000)")
  const ready = once(child.stdout, 'data')
  const closed = once(child, 'close')
  let closes = 0
  const transport = new ChildStdioMcpTransport(child)
  transport.onclose = () => {
    closes += 1
  }
  await transport.start()
  try {
    await ready
    // Windows can't close just its own stdout pipe, so end it the way its EOF would.
    child.stdout.emit('end')
    await expect(
      transport.send({ jsonrpc: '2.0', method: 'notifications/test', params: {} })
    ).rejects.toThrow('ended')
    expect(closes).toBe(1)
    expect(child.exitCode).toBeNull()
  } finally {
    child.kill('SIGKILL')
    await closed
  }
  expect(closes).toBe(1)
})
