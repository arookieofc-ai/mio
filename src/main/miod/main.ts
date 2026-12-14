import '../memory/host-malloc-tunables-claim'
import '../ipc/pty/host-env/inherited-mio-identity-claim'
import process from 'node:process'
import { main } from './serve-startup/miod-command-startup'
import { resolveMiodExitCode } from './serve-startup/miod-exit-code'
import { reserveServeStdoutForReadiness } from '../server/serve-stdout-boundary'
import { runMiodNativePreflightVerdict } from './native-runtime/miod-native-preflight'
import {
  MIOD_PROFILE_PREFLIGHT_FLAG,
  MIOD_STARTUP_PREFLIGHT_FLAG
} from '../../shared/remote-runtime/miod-distribution/miod-profile-preflight'
import { onNodePtyLoadFailure } from '../providers/pty/node-pty-load-failure'
import {
  confirmBundledMiodStartupQualified,
  discardBundledMiodStartupQualification,
  forgetBundledMiodStartupQualification,
  preflightBundledMiodStartup,
  runMiodProfilePreflight
} from './runtime-launch/miod-profile-preflight'
import { assertMiodServerRuntime } from './runtime-launch/miod-bundled-runtime'
import {
  formatMiodNativePreflightReport,
  MIOD_NATIVE_PREFLIGHT_FLAG
} from '../../shared/remote-runtime/miod-distribution/miod-native-preflight-report'
import {
  MIOD_CANCEL_MANAGED_STOP_FLAG,
  MIOD_COMPLETE_MANAGED_STOP_FLAG
} from '../../shared/remote-runtime/miod-lifecycle/miod-stop-request'
import {
  MIOD_WINDOWS_BREAKAWAY_CONTRACT,
  WINDOWS_BREAKAWAY_LAUNCH_FLAG
} from '../../shared/remote-runtime/miod-lifecycle/windows-breakaway-launch'
import { runWindowsBreakawayLaunchIfRequested } from './runtime-launch/windows-breakaway-launcher'
import { parseArgs } from './serve-startup/miod-command-arguments'
import { MIOD_RECLAIM_STALE_LOCK_FLAG } from '../../shared/remote-runtime/miod-lifecycle/miod-stale-lock-reclaim'
import { installFatalSignalListenerGuard } from '../crash-reporting/fatal-signal-listener-guard'
import { MIOD_STARTUP_FAILURE_PREFIX } from '../../shared/remote-runtime/miod-lifecycle/miod-startup-failure'

// A fatal V8 trap must crash, never spin on a JS fault-signal listener.
installFatalSignalListenerGuard()

function failStartup(error: unknown): void {
  console.error(MIOD_STARTUP_FAILURE_PREFIX, error)
  // Distinguish configuration refusals so supervisors cannot restart-spin on them.
  process.exit(resolveMiodExitCode(error))
}

// A resolved plain-Node module graph proves the build guard; skip probes, ports and data-root locks.
if (process.argv.includes('--miod-smoke-load-check')) {
  // Activation loads lazily at startup; load it here so the guard still covers its graph.
  void Promise.all([
    import('../backend/core-runtime-activation'),
    import('./host-runtime/miod-schedulers')
  ]).then(() => process.exit(0), failStartup)
} else if (process.argv[2] === '--miod-structured-provider-load-check') {
  // One-shot launch and stop commands must skip server startup and preflights.
  void import('./native-runtime/miod-structured-provider-smoke')
    .then(({ smokeLoadMiodStructuredProviders }) => smokeLoadMiodStructuredProviders())
    .then(() => process.exit(0))
    .catch(failStartup)
} else if (process.argv[2] === WINDOWS_BREAKAWAY_LAUNCH_FLAG) {
  void runWindowsBreakawayLaunchIfRequested(MIOD_WINDOWS_BREAKAWAY_CONTRACT, process.argv).catch(
    failStartup
  )
} else if (
  process.argv[2] === MIOD_COMPLETE_MANAGED_STOP_FLAG ||
  process.argv[2] === MIOD_CANCEL_MANAGED_STOP_FLAG
) {
  void import('./host-lifecycle/managed-stop/miod-managed-stop-command').then(
    ({ runMiodManagedStopCommandAndExit }) =>
      runMiodManagedStopCommandAndExit(process.argv.slice(2))
  )
} else if (process.argv[2] === MIOD_RECLAIM_STALE_LOCK_FLAG) {
  void import('./instance-lock/miod-stale-lock-reclaim').then(
    ({ runMiodStaleLockReclaimCommandAndExit }) =>
      runMiodStaleLockReclaimCommandAndExit(process.argv.slice(2))
  )
} else {
  void startMiodProcess().catch(failStartup)
}

async function startMiodProcess(): Promise<void> {
  const argv = process.argv.slice(2)
  if ((argv.includes('--help') || argv.includes('-h')) && parseArgs(argv).help) {
    await main(argv)
    return
  }
  await assertMiodServerRuntime()
  const flag = process.argv[2]
  if (flag === MIOD_NATIVE_PREFLIGHT_FLAG && process.argv.length === 3) {
    const { checkNodePtyPrecondition } = await import('./native-runtime/node-pty-precondition')
    const verdict = await checkNodePtyPrecondition()
    const report = formatMiodNativePreflightReport(verdict.status, verdict.reason ?? null)
    process.stdout.write(`${report}\n`, () => process.exit(0))
  } else if (
    (flag === MIOD_STARTUP_PREFLIGHT_FLAG && process.argv.length === 4) ||
    (flag === MIOD_PROFILE_PREFLIGHT_FLAG &&
      (process.argv.length === 4 || process.argv.length === 5))
  ) {
    await runMiodProfilePreflight(process.argv[3], {
      nativeFeatures: flag === MIOD_PROFILE_PREFLIGHT_FLAG,
      servedUserDataPath: process.argv[4]
    })
    // The owner reads EOF; lingering native handles must not keep this probe alive.
    process.stdout.write('', () => process.exit(0))
  } else {
    // Stdout is the readiness API; send incidental diagnostics to stderr.
    reserveServeStdoutForReadiness()
    const qualified = await preflightBundledMiodStartup()
    onNodePtyLoadFailure(() => void discardBundledMiodStartupQualification())
    // Probe before deferred node-pty loading can crash this process; a slot qualified on this
    // unchanged host passed it on its last launch.
    if ((await runMiodNativePreflightVerdict({ qualified })) !== 'ok') {
      forgetBundledMiodStartupQualification()
    }
    await main()
    await confirmBundledMiodStartupQualified()
  }
}
