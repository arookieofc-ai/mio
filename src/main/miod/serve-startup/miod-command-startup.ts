import { startMiod } from '../host-runtime/miod-entry'
import process from 'node:process'
import { resolveMiodInstallRoot } from '../host-runtime/miod-app-paths'
import { MIOD_USAGE, parseArgs } from './miod-command-arguments'
import {
  installMiodShutdownSignals,
  type MiodShutdownTrigger
} from '../host-lifecycle/miod-lifecycle'
import { installMiodProcessErrorGuards } from '../host-lifecycle/miod-process-error-guards'
import { installMiodStopRequestListeners } from '../host-lifecycle/managed-stop/miod-stop-request-listener'
import { prepareMiodManagedStop } from '../host-lifecycle/managed-stop/miod-managed-stop-admission'
import { MIOD_MANAGED_STOP_PREPARE_DEADLINE_MS } from '../host-lifecycle/managed-stop/miod-stop-deadlines'
import { bindMiodIdleShutdown } from '../host-lifecycle/idle-exit/miod-managed-idle-exit-host'

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv)
  if (options.help) {
    console.log(MIOD_USAGE)
    return
  }
  let shutdownTrigger: MiodShutdownTrigger | null = null
  // Fire-and-forget startup work can reject before its first await completes.
  installMiodProcessErrorGuards(() => shutdownTrigger)
  const startup = startMiod(options)
  const requestShutdown = installMiodShutdownSignals(async () => (await startup).stop())
  shutdownTrigger = requestShutdown
  const handle = await startup
  // Stop requests must name the runtime/instance established by startup.
  installMiodStopRequestListeners(
    (managedStop) =>
      requestShutdown(
        'stop request',
        undefined,
        0,
        managedStop
          ? {
              run: (signal) =>
                prepareMiodManagedStop(managedStop, undefined, undefined, undefined, signal),
              deadlineMs: MIOD_MANAGED_STOP_PREPARE_DEADLINE_MS
            }
          : undefined
      ),
    {
      installRoot: resolveMiodInstallRoot(),
      managedStop: handle.managedStop
    }
  )
  bindMiodIdleShutdown(requestShutdown)
}
