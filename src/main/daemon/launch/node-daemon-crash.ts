import { probeDaemonProcessIdentity } from '../endpoint/identity/daemon-incarnation-evidence'
import { reportFoundDaemonEnd } from '../observability/found-daemon-end'
import {
  claimExitedNodeDaemon,
  readNodeDaemonRuns,
  readNodeDaemonSession,
  type NodeDaemonRun
} from './node-daemon-run-record'

export async function settleNodeDaemonCrashes(
  runtimeDir: string,
  answeringNonce?: string | null
): Promise<void> {
  if (process.platform !== 'linux' && process.platform !== 'win32') {
    return
  }
  const runs = (await readNodeDaemonRuns(runtimeDir)).filter(
    ({ launchNonce }) => launchNonce !== answeringNonce
  )
  if (!runs.length) {
    return
  }
  const session = await readNodeDaemonSession()
  if (!session) {
    return
  }
  await Promise.all(
    runs.map(async (run) => {
      if (!(await hasNodeDaemonExited(run)) || !(await claimExitedNodeDaemon(runtimeDir, run))) {
        return
      }
      // A reboot or a Windows sign-out also ends the process.
      if (run.bootId === session.bootId && run.windowsLogonId === session.windowsLogonId) {
        reportFoundDaemonEnd(run)
      }
    })
  )
}

async function hasNodeDaemonExited(run: NodeDaemonRun): Promise<boolean> {
  const evidence = await probeDaemonProcessIdentity(
    {
      identity: { pid: run.pid, startedAtMs: run.startedAtMs, launchNonce: run.launchNonce },
      ...(run.linuxStartTicks ? { linuxStartTicks: run.linuxStartTicks, bootId: run.bootId } : {})
    },
    { socketPath: run.socketPath, tokenPath: run.tokenPath }
  )
  return evidence.state === 'gone'
}
