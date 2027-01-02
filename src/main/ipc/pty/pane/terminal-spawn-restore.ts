import type { PtySpawnResult } from '../../../providers/pty/spawn-result'
import type { MioRuntimeService } from '../../../runtime/mio-runtime'
import { rendererSerializerReadiness } from './renderer-terminal-serializer-readiness'
import { buildFreshShellViewportSequence } from '../../../../shared/terminal/viewport/terminal-fresh-shell-viewport'

export function seedHeadlessTerminalFromSpawnResult(
  runtime: MioRuntimeService | undefined,
  result: PtySpawnResult
): void {
  if (!runtime || (result.isReattach === true && rendererSerializerReadiness.has(result.id))) {
    return
  }
  if (typeof result.snapshot === 'string' && result.snapshot.length > 0) {
    const size =
      typeof result.snapshotCols === 'number' && typeof result.snapshotRows === 'number'
        ? { cols: result.snapshotCols, rows: result.snapshotRows }
        : undefined
    runtime.seedHeadlessTerminal(result.id, result.snapshot, size, {
      ...(typeof result.snapshotKittyKeyboardFlags === 'number'
        ? { kittyKeyboardFlags: result.snapshotKittyKeyboardFlags }
        : {}),
      ...(result.snapshotTerminalOwner ? { terminalOwner: result.snapshotTerminalOwner } : {}),
      ...(result.providerSeq !== undefined ? { providerSeq: result.providerSeq } : {})
    })
  } else if (
    result.coldRestore &&
    typeof result.coldRestore.scrollback === 'string' &&
    result.coldRestore.scrollback.length > 0
  ) {
    const size =
      typeof result.coldRestore.cols === 'number' && typeof result.coldRestore.rows === 'number'
        ? { cols: result.coldRestore.cols, rows: result.coldRestore.rows }
        : undefined
    // A fresh shell follows the restored history: park the cursor below it, as the window does,
    // or a view painted from this copy (a paired host's desktop, a phone) joins the new prompt.
    // Cold restores come only from this host's daemon, so its platform names the PTY backend.
    const seed = `${result.coldRestore.scrollback}${buildFreshShellViewportSequence(
      size?.rows ?? 24,
      process.platform === 'win32'
    )}`
    runtime.seedHeadlessTerminal(result.id, seed, size, {
      cwd: result.coldRestore.cwd,
      oscLinks: result.coldRestore.oscLinks,
      preferProviderIfExisting: true
    })
  } else if (typeof result.replay === 'string' && result.replay.length > 0) {
    runtime.seedHeadlessTerminal(result.id, result.replay)
  }
}
