import '../../memory/host-malloc-tunables-claim'
import '../../ipc/pty/host-env/inherited-mio-identity-claim'
import { installFatalSignalListenerGuard } from '../../crash-reporting/fatal-signal-listener-guard'
import { resolveMiodExitCode } from '../serve-startup/miod-exit-code'
import { assertMiodServerRuntime } from './miod-bundled-runtime'
import { runMiodProfilePreflight } from './miod-profile-preflight'

installFatalSignalListenerGuard()

void assertMiodServerRuntime()
  .then(() => runMiodProfilePreflight(process.argv[2], { nativeFeatures: false }))
  .then(() => process.stdout.write('', () => process.exit(0)))
  .catch((error: unknown) => {
    console.error('miod: failed to start:', error)
    process.exit(resolveMiodExitCode(error))
  })
