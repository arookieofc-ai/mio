import { runProcess } from '@mio/process-host'
import type { ProcessResult, ProcessSpec } from '@mio/process-host/process-spec'
import {
  canSpawnOnWorkerThread,
  isAbandonedWorkerChildError
} from '../../../worker-thread-child-process/worker-thread-child-process'
import { launchProcessSpecOnWindowsWorker } from './process-spec-worker-launch'

/** Windows launches queue on one worker, and an antivirus scan can hold one for over 20 s. */
const WORKER_START_ALLOWANCE_MS = 55_000

export type ReadOnlyProbe = ProcessSpec & { timeoutMs: number }
export type ReadOnlyProbeResult = ProcessResult & { sinceStartMs?: number }

/** Read-only probes can retry after a worker loss because they do not mutate the target. */
export async function runReadOnlyProbe(
  probe: ReadOnlyProbe,
  startAllowanceMs = WORKER_START_ALLOWANCE_MS
): Promise<ReadOnlyProbeResult> {
  if (
    process.platform !== 'win32' ||
    process.env.MIO_CHILD_PROCESS_WORKER_DISABLED === '1' ||
    !canSpawnOnWorkerThread()
  ) {
    return runProcess(probe)
  }

  let startedAt = Number.POSITIVE_INFINITY
  try {
    const result = await runProcess({
      ...probe,
      timeoutMs: startAllowanceMs + probe.timeoutMs,
      launch: (spec, outputCapture) => {
        const launched = launchProcessSpecOnWindowsWorker(
          spec,
          undefined,
          () => {},
          true,
          outputCapture
        )
        launched?.child.once('spawn', () => {
          startedAt = performance.now()
        })
        return launched
      }
    })
    return { ...result, sinceStartMs: performance.now() - startedAt }
  } catch (error) {
    if (!isAbandonedWorkerChildError(error)) {
      throw error
    }
    // The worker was lost, not the program. The probe only reads, so it can run again here.
    return runProcess(probe)
  }
}
