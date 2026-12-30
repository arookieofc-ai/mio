// Which of the host's terminals give agy another login than the host's own (another home,
// credential store or session bus), by the environment each spawned with. Saved accounts never
// name such a login, so a switch neither moves nor restarts agy there.

import { paneIdentityKey } from '../../shared/workspace-layout/stable-pane-id'
import { agyLaunchIsForeign } from './agy-launch-credential-authority'
import { AGY_HOST_SELECTION } from './agy-account-selection'

type PaneAuthority = {
  foreign: Promise<boolean>
  /** The terminal this spawn became; unset until it registers. */
  terminal?: string
  login?: { account: string; session?: string; release?: () => void }
}

// One entry per live pane: a spawn replaces its pane's entry, and its terminal's exit removes it.
const authorityByPaneKey = new Map<string, PaneAuthority>()
const paneKeyByPtyId = new Map<string, string>()

/** A host terminal is spawning for `paneKey` with `env`; it replaces the pane's earlier answer. */
export function noteAgyTerminalAuthority(
  paneKey: string,
  env: NodeJS.ProcessEnv,
  envToDelete: readonly string[] = []
): (account: string) => void {
  const key = paneIdentityKey(paneKey)
  const authority: PaneAuthority = {
    foreign: agyLaunchIsForeign(env, { envToDelete }).catch(() => false)
  }
  authorityByPaneKey.get(key)?.login?.release?.()
  authorityByPaneKey.set(key, authority)
  return (account) => {
    authority.login = { account }
  }
}

/** The terminal a pane's latest spawn became. */
export function bindAgyTerminalAuthority(paneKey: string, ptyId: string): void {
  const key = paneIdentityKey(paneKey)
  const authority = authorityByPaneKey.get(key)
  if (authority && authority.terminal === undefined) {
    authority.terminal = ptyId
    paneKeyByPtyId.set(ptyId, key)
    if (authority.login && authority.login.account === AGY_HOST_SELECTION.target()) {
      authority.login.release = AGY_HOST_SELECTION.track(authority.login.account)
    }
  }
}

/** Bind the prepared login to the first conversation of this invocation only. */
export function agyTerminalAccount(paneKey: string, ptyId: string, session: string) {
  const authority = authorityByPaneKey.get(paneIdentityKey(paneKey))
  const login = authority?.login
  if (authority?.terminal !== ptyId || !login?.release) {
    return undefined
  }
  login.session ??= session
  return login.session === session ? login.account : undefined
}

export function forgetAgyTerminalAccount(ptyId: string): void {
  const paneKey = paneKeyByPtyId.get(ptyId)
  const authority = paneKey ? authorityByPaneKey.get(paneKey) : undefined
  if (authority?.terminal === ptyId) {
    authority.login?.release?.()
    delete authority.login
  }
}

/** A terminal exited: its pane's answer goes, unless a newer spawn there replaced it already. */
export function forgetAgyTerminalAuthority(ptyId: string): void {
  const paneKey = paneKeyByPtyId.get(ptyId)
  if (paneKey === undefined) {
    return
  }
  forgetAgyTerminalAccount(ptyId)
  paneKeyByPtyId.delete(ptyId)
  if (authorityByPaneKey.get(paneKey)?.terminal === ptyId) {
    authorityByPaneKey.delete(paneKey)
  }
}

/** Whether agy in this pane's terminal reads another login than the host's own; false when its
 *  spawn wasn't seen (it then inherited the host's environment). */
export function agyTerminalIsForeign(paneKey: string): Promise<boolean> {
  return authorityByPaneKey.get(paneIdentityKey(paneKey))?.foreign ?? Promise.resolve(false)
}
