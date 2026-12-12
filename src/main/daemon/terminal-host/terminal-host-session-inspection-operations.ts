import type { Session } from '../sessions/session'
import type { TakePendingOutputResult } from '../protocol/daemon-rpc-contract'
import type { TerminalSnapshot, TerminalSnapshotReadOptions } from '../protocol/terminal-snapshot'

export async function confirmTerminalHostForegroundProcess(
  session: Session | undefined,
  currentSession?: () => Session | undefined
): Promise<string | null> {
  if (!session || !session.isAlive) {
    return null
  }
  const result = await session.confirmForegroundProcess()
  return session.isAlive && (!currentSession || currentSession() === session) ? result : null
}

export async function confirmTerminalHostShellForeground(
  session: Session | undefined,
  currentSession: () => Session | undefined
): Promise<boolean> {
  if (session?.isAlive !== true) {
    return false
  }
  const confirmed = await session.confirmShellForeground()
  return confirmed && currentSession() === session && session.isAlive
}

export function getTerminalHostSnapshot(
  session: Session | undefined,
  opts: { scrollbackRows?: number }
): TerminalSnapshot | null {
  return session?.isAlive ? session.getSnapshot(opts) : null
}

export async function getSettledTerminalHostSnapshot(
  session: Session | undefined,
  opts: TerminalSnapshotReadOptions
) {
  if (!session || !session.isAlive) {
    return null
  }
  await session.settleShellOwnershipConfirmation()
  return opts.visibleProjection === true
    ? session.getVisibleProjection()
    : session.getSnapshot(opts)
}

export function getTerminalHostPartialEscapeTail(session: Session | undefined): string {
  return session?.isAlive ? session.getPartialEscapeTailAnsi() : ''
}

export function getTerminalHostAppliedSize(
  session: Session | undefined
): { cols: number; rows: number } | null {
  return session?.isAlive ? session.getAppliedSize() : null
}

export function takeTerminalHostPendingOutput(
  session: Session | undefined,
  includeSnapshot: boolean,
  opts: { teardownSnapshot?: boolean }
): TakePendingOutputResult | null {
  return session?.isAlive ? session.takePendingOutput(includeSnapshot, opts) : null
}
