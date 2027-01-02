import type { Socket } from 'node:net'
import type { MiodStdioBridgeMode } from './miod-stdio-bridge-script'
import {
  MiodStdioBridgeBase64Encoder,
  MiodStdioBridgeDecoder,
  type MiodStdioBridgeSignal
} from './miod-stdio-bridge-stream'
import type { RemoteCommandChannel } from '../install/remote-install-transport'
import {
  closeForwardChannelQuietly,
  type PortForwardStartOptions,
  type StartedPortForward
} from '../../ssh/port-forwarding/ssh-port-forward-provider'
import { PortForwardListener } from '../../ssh/port-forwarding/ssh2-port-forward-provider'

// OpenSSH defaults to 10 sessions; cap bridges at 8 to leave capacity for exec work.
export const MIOD_STDIO_BRIDGE_MAX_CHANNELS = 8
const MIOD_STDIO_BRIDGE_QUEUE_TIMEOUT_MS = 30_000

type MiodStdioBridgeChannelFactory = () => Promise<{
  channel: RemoteCommandChannel
  mode: MiodStdioBridgeMode
}>

export async function listenMiodStdioBridge(
  options: PortForwardStartOptions,
  openChannel: MiodStdioBridgeChannelFactory,
  maxChannels = MIOD_STDIO_BRIDGE_MAX_CHANNELS
): Promise<StartedPortForward> {
  const channels = new Set<RemoteCommandChannel>()
  const waiting: { socket: Socket; timer: ReturnType<typeof setTimeout> }[] = []
  let open = 0

  const admitNext = (): void => {
    while (open < maxChannels) {
      const next = waiting.shift()
      if (!next) {
        return
      }
      clearTimeout(next.timer)
      void bridgeSocket(next.socket)
    }
  }
  const release = (): void => {
    open -= 1
    admitNext()
  }

  const bridgeSocket = async (socket: Socket): Promise<void> => {
    if (listener.closed || socket.destroyed) {
      return
    }
    open += 1
    let opened: Awaited<ReturnType<MiodStdioBridgeChannelFactory>>
    try {
      opened = await openChannel()
    } catch {
      socket.destroy()
      release()
      return
    }
    const { channel, mode } = opened
    channel.once('close', release)
    if (listener.closed || socket.destroyed) {
      closeForwardChannelQuietly(channel)
      return
    }
    channels.add(channel)
    channel.once('close', () => channels.delete(channel))
    pipeSocketThroughBridge(socket, channel, mode)
  }

  const listener = new PortForwardListener(options, (socket) => {
    const entry = {
      socket,
      timer: setTimeout(() => socket.destroy(), MIOD_STDIO_BRIDGE_QUEUE_TIMEOUT_MS)
    }
    socket.on('close', () => {
      clearTimeout(entry.timer)
      const index = waiting.indexOf(entry)
      if (index !== -1) {
        waiting.splice(index, 1)
      }
    })
    waiting.push(entry)
    admitNext()
  })

  await listener.listen()
  return listener.started(() => {
    for (const { timer } of waiting.splice(0)) {
      clearTimeout(timer)
    }
    for (const channel of channels) {
      closeForwardChannelQuietly(channel)
    }
  })
}

function pipeSocketThroughBridge(
  socket: Socket,
  channel: RemoteCommandChannel,
  mode: MiodStdioBridgeMode
): void {
  const decoder = new MiodStdioBridgeDecoder(mode)
  // Refused dials close only their socket, matching forwarding-channel refusal.
  decoder.once('signal', (signal: MiodStdioBridgeSignal) => {
    if (signal !== 'ready') {
      socket.destroy()
      closeForwardChannelQuietly(channel)
    }
  })
  decoder.on('error', () => {
    socket.destroy()
    closeForwardChannelQuietly(channel)
  })
  channel.pipe(decoder).pipe(socket)
  if (mode === 'base64') {
    socket.pipe(new MiodStdioBridgeBase64Encoder()).pipe(channel)
  } else {
    socket.pipe(channel)
  }
  channel.stderr.resume()
  channel.on('error', () => socket.destroy())
  channel.on('close', () => {
    if (!socket.writableEnded) {
      socket.destroy()
    }
  })
  socket.on('close', () => closeForwardChannelQuietly(channel))
}
