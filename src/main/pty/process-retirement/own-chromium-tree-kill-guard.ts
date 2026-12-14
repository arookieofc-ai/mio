import {
  recordRefusedOwnChromiumTreeKill,
  recordSelfInitiatedTreeKill,
  type SelfInitiatedTreeKillScope
} from '../../crash-reporting/process-exits/self-initiated-tree-kill-log'
import { readMioChromiumProcessPids } from './mio-chromium-process-pids'

/** Refusal forbids only the PID-based tree walk; callers must still kill the root through its handle. */
export function admitSelfInitiatedTreeKill(target: {
  pid: number
  site: string
  scope: SelfInitiatedTreeKillScope
}): boolean {
  let refused = false
  if (target.scope === 'win-taskkill-tree') {
    const ownChromiumPids = readMioChromiumProcessPids()
    // Windows PID reuse can target Chromium; fail closed when metrics are unreadable (#10680).
    refused =
      ownChromiumPids === null || target.pid === process.pid || ownChromiumPids.has(target.pid)
  }
  try {
    if (refused) {
      recordRefusedOwnChromiumTreeKill(target)
    } else {
      recordSelfInitiatedTreeKill(target)
    }
  } catch {
    // Recording failures must neither interrupt termination nor change the guard’s decision.
  }
  return !refused
}
