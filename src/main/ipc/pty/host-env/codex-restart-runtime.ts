// A restart's armed Codex account move, keyed by leaf so a pane moved between tabs still matches.

import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'

export type RuntimeCodexRestartEntry = {
  resumeOnSelectedAccount: boolean
}

const pendingRuntimeCodexAccountRestarts = new Map<string, RuntimeCodexRestartEntry>()

export function armRuntimeCodexAccountRestart(
  paneKey: string,
  entry: RuntimeCodexRestartEntry
): () => void {
  const key = parsePaneKey(paneKey)?.leafId ?? paneKey
  pendingRuntimeCodexAccountRestarts.set(key, entry)
  return () => {
    if (pendingRuntimeCodexAccountRestarts.get(key) === entry) {
      pendingRuntimeCodexAccountRestarts.delete(key)
    }
  }
}

/** Windows keeps the old account: moving its shared history needs the writer-lock proof. */
export const canMoveReplacementCodexAccount = (): boolean => process.platform !== 'win32'

export const takeRuntimeCodexAccountRestart = (paneKey: string | undefined) => {
  const key = paneKey && (parsePaneKey(paneKey)?.leafId ?? paneKey)
  const entry = key ? pendingRuntimeCodexAccountRestarts.get(key) : undefined
  if (entry && key) {
    pendingRuntimeCodexAccountRestarts.delete(key)
  }
  return entry
}
