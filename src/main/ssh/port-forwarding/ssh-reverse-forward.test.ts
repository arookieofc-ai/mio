import { EventEmitter } from 'node:events'
import { createServer, type Server, type Socket } from 'node:net'
import { Duplex } from 'node:stream'
import type { Client as SshClient, ClientChannel } from 'ssh2'
import { expect, it } from 'vitest'
import type { SshConnection } from '../connection/ssh-connection'
import { closeSshReverseForwards } from '../connection/ssh-reverse-forward-lifecycle'
import { openSshReverseForward } from './ssh-reverse-forward'

class FakeChannel extends Duplex {
  readonly received: Buffer[] = []
  closeCalls = 0
  private ended = false

  override _read(): void {}

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    this.received.push(Buffer.from(chunk))
    callback()
  }

  close(): void {
    this.closeCalls += 1
    if (this.ended) {
      return
    }
    this.ended = true
    this.push(null)
    this.destroy()
  }
}

type EchoServer = {
  server: Server
  port: number
  sockets: Set<Socket>
  close: () => Promise<void>
}

async function startEchoServer(prefix: string): Promise<EchoServer> {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('data', (chunk) => socket.write(`${prefix}${chunk.toString('utf8')}`))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Echo server did not bind a TCP port')
  }
  return {
    server,
    port: address.port,
    sockets,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy()
      }
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}

it('keeps concurrent reverse forwards isolated and closes each on teardown or client drop', async () => {
  const echoA = await startEchoServer('A:')
  const echoB = await startEchoServer('B:')
  try {
    let nextRemotePort = 41_000
    const bindCalls: [string, number][] = []
    const unforwardCalls: [string, number][] = []
    const client = Object.assign(new EventEmitter(), {
      forwardIn(
        bindAddress: string,
        bindPort: number,
        callback: (error: Error | undefined, port: number) => void
      ) {
        bindCalls.push([bindAddress, bindPort])
        const remotePort = nextRemotePort++
        queueMicrotask(() => callback(undefined, remotePort))
        return client
      },
      unforwardIn(bindAddress: string, remotePort: number, callback?: () => void) {
        unforwardCalls.push([bindAddress, remotePort])
        callback?.()
        return client
      }
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test implements the ssh2 client events and forward methods used by the code under test.
    const sshClient = client as unknown as SshClient
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the connection getters read by openSshReverseForward are needed.
    const conn = {
      isDisposed: () => false,
      getClient: () => sshClient,
      usesSystemSshTransport: () => false
    } as unknown as SshConnection

    const forwardA = await openSshReverseForward(conn, echoA.port)
    const forwardB = await openSshReverseForward(conn, echoB.port)
    expect(bindCalls).toEqual([
      ['127.0.0.1', 0],
      ['127.0.0.1', 0]
    ])
    expect(forwardA.remotePort).not.toBe(forwardB.remotePort)
    expect(client.listenerCount('tcp connection')).toBe(1)

    let mismatchedAccepted = false
    let mismatchedRejected = false
    client.emit(
      'tcp connection',
      { srcIP: '203.0.113.9', srcPort: 5000, destIP: '127.0.0.1', destPort: 59_999 },
      () => {
        mismatchedAccepted = true
        return new FakeChannel()
      },
      () => {
        mismatchedRejected = true
      }
    )
    expect(mismatchedAccepted).toBe(false)
    expect(mismatchedRejected).toBe(false)

    const channelA = new FakeChannel()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: FakeChannel exposes the Duplex surface the forward code pipes.
    const clientChannelA = channelA as unknown as ClientChannel
    client.emit(
      'tcp connection',
      {
        srcIP: '203.0.113.9',
        srcPort: 5001,
        destIP: '127.0.0.1',
        destPort: forwardA.remotePort
      },
      () => clientChannelA,
      () => {}
    )
    channelA.push(Buffer.from('ping-a'))
    await expect.poll(() => Buffer.concat(channelA.received).toString('utf8')).toBe('A:ping-a')

    forwardA.close()
    expect(unforwardCalls).toEqual([['127.0.0.1', forwardA.remotePort]])
    expect(channelA.closeCalls).toBeGreaterThan(0)
    await forwardA.closed
    expect(client.listenerCount('tcp connection')).toBe(1)

    const channelB = new FakeChannel()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: FakeChannel exposes the Duplex surface the forward code pipes.
    const clientChannelB = channelB as unknown as ClientChannel
    client.emit(
      'tcp connection',
      {
        srcIP: '203.0.113.9',
        srcPort: 5002,
        destIP: '127.0.0.1',
        destPort: forwardB.remotePort
      },
      () => clientChannelB,
      () => {}
    )
    channelB.push(Buffer.from('ping-b'))
    await expect.poll(() => Buffer.concat(channelB.received).toString('utf8')).toBe('B:ping-b')

    client.emit('close')
    await forwardB.closed
    expect(channelB.closeCalls).toBeGreaterThan(0)
    expect(client.listenerCount('tcp connection')).toBe(0)
    expect(unforwardCalls).toEqual([['127.0.0.1', forwardA.remotePort]])

    const forwardC = await openSshReverseForward(conn, echoA.port)
    closeSshReverseForwards(conn)
    await forwardC.closed
    expect(unforwardCalls).toEqual([
      ['127.0.0.1', forwardA.remotePort],
      ['127.0.0.1', forwardC.remotePort]
    ])
    expect(client.listenerCount('tcp connection')).toBe(0)
  } finally {
    await echoA.close()
    await echoB.close()
  }
})
