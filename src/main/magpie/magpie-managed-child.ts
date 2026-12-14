import type { Readable } from 'node:stream'
import { spawnProcess } from '@mio/process-host'
import type { ProcessSpec } from '@mio/process-host/process-spec'
import {
  childProcessHasExited,
  forceTerminateProcessTree,
  signalProcessTree
} from '@mio/process-host/process-tree-termination'

const STOP_GRACE_MS = 2500

export type ManagedMagpieChild = {
  stdout: Readable | null
  stderr: Readable | null
  pid?: number
  exitCode: number | null
  signalCode: NodeJS.Signals | null
  killed: boolean
  once(event: 'error', listener: (err: Error) => void): unknown
  once(
    event: 'exit' | 'close',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void
  ): unknown
}

type ManagedMagpieChildOptions = {
  spawnImpl?: (spec: ProcessSpec) => ManagedMagpieChild
  terminateImpl?: (child: ManagedMagpieChild) => Promise<void>
}

async function terminateRealChildTree(child: ReturnType<typeof spawnProcess>): Promise<void> {
  if (childProcessHasExited(child)) {
    return
  }
  const waitForExit = new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(graceTimer)
      resolve()
    }
    const graceTimer = setTimeout(done, STOP_GRACE_MS)
    graceTimer.unref?.()
    child.once('close', done)
    child.once('exit', done)
  })
  await signalProcessTree(child, 'SIGTERM')
  await waitForExit
  if (!childProcessHasExited(child)) {
    await forceTerminateProcessTree(child)
  }
}

export function launchManagedMagpieChild(
  spec: ProcessSpec,
  options: ManagedMagpieChildOptions
): { child: ManagedMagpieChild; terminate: () => Promise<void> } {
  if (options.spawnImpl) {
    const mockChild = options.spawnImpl(spec)
    return {
      child: mockChild,
      terminate: () => options.terminateImpl?.(mockChild) ?? Promise.resolve()
    }
  }
  const realChild = spawnProcess(spec)
  return {
    child: realChild,
    terminate: () => terminateRealChildTree(realChild)
  }
}
