/**
 * What a bridge WSL pane is running, read inside its distro. On Windows the pane's own process is
 * `wsl.exe`, which every live pane has, so the host process table cannot tell an idle shell from a
 * running program. Each guest process of a pane inherits `MIO_PANE_KEY`.
 *
 * The guest table (wsl-guest-pane-processes) lists only tagged processes: a job started without
 * the key (`env -i`) is invisible to it, so a pane with no tagged member besides its shell reads
 * `shell-idle` — the move's gate treats that as positive evidence, not proof. A member whose comm
 * is a shell counts busy regardless: its argv isn't read, so a `-c` script would look interactive.
 */
import { recognizeAgentProcess } from '../../../shared/agent-status/process/agent-process-recognition'
import { paneShells, type WslGuestProcessRow } from '../execution/wsl-guest-pane-processes'

/**
 * `agent`: the shell's one foreground job is an agent CLI and everything else running is its own
 * subtree, so its hook status decides; Windows sees only `wsl.exe` and could never say so.
 */
export type WslMoveGuestPaneForeground =
  | 'shell-idle'
  | 'process-running'
  | 'unverifiable'
  | { agent: string }

/** A pane whose shell cannot be found is unverifiable, never idle. */
export function classifyWslMoveGuestPaneForeground(
  rows: readonly WslGuestProcessRow[],
  paneKey: string
): WslMoveGuestPaneForeground {
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  const shells = paneShells(rows, paneKey)
  if (shells.length !== 1) {
    // None, or a second root (a tagged daemon that is itself a shell): never read as idle.
    return shells.length === 0 ? 'unverifiable' : 'process-running'
  }
  const [shell] = shells
  const ancestors = new Set<number>()
  for (let row = byPid.get(shell.ppid); row && !ancestors.has(row.pid); row = byPid.get(row.ppid)) {
    ancestors.add(row.pid)
  }
  const members = rows.filter(
    (row) =>
      row.pid !== shell.pid &&
      !ancestors.has(row.pid) &&
      (row.paneKey === paneKey || descendsFrom(row, shell.pid, byPid))
  )
  if (members.length === 0) {
    return 'shell-idle'
  }
  const agents = members.flatMap((row) => {
    const agent = row.ppid === shell.pid ? recognizeAgentProcess(row.comm)?.agent : undefined
    return agent ? [{ pid: row.pid, agent }] : []
  })
  // A job beside the agent (`&`, nohup, a daemon it left behind) still dies with the Sleep.
  if (
    agents.length === 1 &&
    members.every((row) => row.pid === agents[0].pid || descendsFrom(row, agents[0].pid, byPid))
  ) {
    return { agent: agents[0].agent }
  }
  return 'process-running'
}

/** The folder the pane's shell is in; null unless exactly one shell owns the pane. */
export function wslMoveGuestPaneShellCwd(
  rows: readonly WslGuestProcessRow[],
  paneKey: string
): string | null {
  const shells = paneShells(rows, paneKey)
  return shells.length === 1 ? (shells[0].cwd ?? null) : null
}

function descendsFrom(
  row: WslGuestProcessRow,
  ancestorPid: number,
  byPid: ReadonlyMap<number, WslGuestProcessRow>
): boolean {
  const seen = new Set<number>()
  for (let current = byPid.get(row.ppid); current; current = byPid.get(current.ppid)) {
    if (current.pid === ancestorPid) {
      return true
    }
    if (seen.has(current.pid)) {
      return false
    }
    seen.add(current.pid)
  }
  return false
}
