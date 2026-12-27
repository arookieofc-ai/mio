import { spawnProcess } from '@mio/process-host'
import {
  HOSTED_PROVIDER_PIPE_FDS,
  type HostedProviderSpawn
} from '../daemon/protocol/daemon-provider-process-protocol'
import { connectProviderOwnerPipe } from './provider-owner-pipe'
import { spawnWithAgentLimit } from './provider-process-spawn'

export async function spawnProviderOwner<Result>(
  spec: HostedProviderSpawn,
  settled: (child: ReturnType<typeof spawnProcess>, pid: number | NodeJS.ErrnoException) => Result,
  failed?: (error: unknown) => Result
): Promise<Result> {
  const pipes = await Promise.allSettled(
    HOSTED_PROVIDER_PIPE_FDS.map((fd) => connectProviderOwnerPipe(spec.path, spec.nonce, fd))
  )
  const sockets = pipes.flatMap((pipe) => (pipe.status === 'fulfilled' ? [pipe.value] : []))
  try {
    if (sockets.length !== HOSTED_PROVIDER_PIPE_FDS.length) {
      throw new Error('Provider owner connection failed')
    }
    const child = spawnWithAgentLimit(
      {
        program: spec.program,
        args: spec.args,
        cwd: spec.cwd,
        env: spec.env,
        detached: true,
        stdio: ['ignore', ...sockets]
      },
      spawnProcess
    )
    child.on('error', () => {})
    const pid = await new Promise<number | NodeJS.ErrnoException>((resolve) => {
      const { pid } = child
      if (pid === undefined) {
        child.once('error', resolve)
      } else {
        resolve(pid)
      }
    })
    if (typeof pid === 'number') {
      return settled(child, pid)
    }
    throw new Error('Provider owner did not expose a process id')
  } catch (error) {
    if (!failed) {
      throw error
    }
    return failed(error)
  } finally {
    // Destroy only this host's descriptors; ending a socket would shut down the app's pipe.
    for (const socket of sockets) {
      socket.destroy()
    }
  }
}
