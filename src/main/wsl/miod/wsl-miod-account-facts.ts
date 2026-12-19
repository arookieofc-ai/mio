/** The Linux account a WSL host runs as, its miod key, and any other account's miod in the distro (#49180). */
import { MiodHostUnsupportedError } from '../../miod/diagnostics/miod-host-unavailable'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import { createWslMiodHostTransport } from './wsl-miod-host-transport'
import { pinnedWslHostLinuxUser } from './wsl-miod-host-user'
import { miodPublicKeyCommand } from '../host-lifecycle/wsl-host-ssh-miod-conflict'
import type { WslMiodHostTarget } from './wsl-miod-host-target'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { MIOD_BUN_RUNTIME_FILENAME } from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'

const USER_MARKER = '__MIO_WSL_USER__ '
const KEY_MARKER = '__MIO_WSL_KEY__ '
const PEER_MARKER = '__MIO_WSL_PEER__ '
// Every managed miod's argv names its entry this way; the probe's own argv runs as this account.
const MIOD_ARGV = '/miod.js --json --bind '

const MIOD_RUNTIMES = `node | node[0-9.]* | nodejs | bun | bun[0-9.]* | ${MIOD_BUN_RUNTIME_FILENAME} | electron`

/** Test seam: where the probe reads the process list. */
type FactsSources = { processes: string }

/** Account and key lines, then the first other account running a managed miod here, if any. */
export function wslAccountFactsCommand(
  sources: FactsSources = { processes: 'ps -eo uid=,args= 2>/dev/null' }
): string {
  return [
    `_mio_me=$(id -u); printf '${USER_MARKER}%s %s\\n' "$_mio_me" "$(id -un 2>/dev/null)";`,
    `printf '${KEY_MARKER}%s\\n' "$(${miodPublicKeyCommand('$HOME')})";`,
    // A parent like su -c carries the same server argv, but only the runtime owns the server.
    `_mio_peer=$(${sources.processes} | while read -r _mio_uid _mio_args; do`,
    `[ "$_mio_uid" != "$_mio_me" ] || continue;`,
    `case "$_mio_args" in (*${quotePosixShell(MIOD_ARGV)}*) ;; (*) continue;; esac;`,
    `_mio_rt=\${_mio_args%%${quotePosixShell(MIOD_ARGV)}*}; _mio_rt=\${_mio_rt% /*};`,
    'while :; do case "$_mio_rt" in (*" --"*) _mio_t=${_mio_rt##* };',
    'case "$_mio_t" in (--*/*) break;; (--*) _mio_rt=${_mio_rt%" $_mio_t"};; (*) break;; esac;; (*) break;; esac; done;',
    '_mio_ex=; case "$_mio_rt" in ("") continue;; (/*) if [ -f "$_mio_rt" ] && [ -x "$_mio_rt" ]; then _mio_ex=1;',
    'else case "$_mio_rt" in (*" -"* | *" /"*) continue;; esac; fi;; (*" "*) continue;; esac;',
    `[ -n "$_mio_ex" ] || case "\${_mio_rt##*/}" in (${MIOD_RUNTIMES}) ;; (*) continue;; esac;`,
    'printf %s "$_mio_uid"; break; done);',
    `printf '${PEER_MARKER}%s %s\\n' "$_mio_peer" "$([ -n "$_mio_peer" ] && getent passwd "$_mio_peer" | cut -d: -f1)"`
  ].join(' ')
}

export const WSL_ACCOUNT_FACTS_COMMAND = wslAccountFactsCommand()

/** `name` is null when the account has no passwd entry, so nothing may pin it. */
export type WslLinuxAccount = { uid: string; name: string | null }

export type WslAccountFacts = {
  account?: WslLinuxAccount
  /** This account's miod host key, or null when it has none yet. */
  ownKey?: string | null
  /** Another account whose managed miod also runs in this distro (on its own port). */
  otherServerAccount?: WslLinuxAccount
}

function readAccount(line: string, marker: string): WslLinuxAccount | null | undefined {
  if (!line.startsWith(marker)) {
    return undefined
  }
  const [uid = '', name = ''] = line.slice(marker.length).trim().split(/\s+/)
  return /^\d+$/.test(uid) ? { uid, name: name || null } : null
}

/** Null when the lines aren't the command's two lines; otherwise whatever they proved. */
export function readWslAccountFacts(
  userLine: string,
  keyLine: string,
  peerLine: string
): WslAccountFacts | null {
  const account = readAccount(userLine, USER_MARKER)
  const peer = readAccount(peerLine, PEER_MARKER)
  if (account === undefined || peer === undefined || !keyLine.startsWith(KEY_MARKER)) {
    return null
  }
  const ownKey = keyLine.slice(KEY_MARKER.length).trim() || null
  return {
    ...(account ? { account, ownKey } : {}),
    ...(peer && peer.uid !== account?.uid ? { otherServerAccount: peer } : {})
  }
}

const warnedPeers = new Set<string>()

/** Each account's miod binds its own port, so they coexist; say once that two run here. */
export function noteWslOtherAccountServer(distro: string, other: WslLinuxAccount): void {
  const key = `${distro}\0${other.uid}`
  if (!warnedPeers.has(key)) {
    warnedPeers.add(key)
    console.warn(
      `[wsl-hosts] ${distro} also runs Mio’s server for the Linux user ${accountName(other)}; this host keeps its own account’s server and port.`
    )
  }
}

/** The distro's default account when the host is pinned to another; null when it's the same or unread. */
export async function readWslDefaultUserBesidePin(
  target: WslMiodHostTarget,
  signal: AbortSignal
): Promise<string | null> {
  const pinned = pinnedWslHostLinuxUser(target.distro)
  if (!pinned) {
    return null
  }
  // Its own wsl.exe, unpinned: only the default user's shell can say who that is.
  const transport = createWslMiodHostTransport({ target, user: null, commandLoops: false, signal })
  try {
    const name = (await execCommand(transport, 'id -un', { signal })).trim()
    return name && name !== pinned ? name : null
  } catch {
    return null
  } finally {
    transport.dispose()
  }
}

function accountName(account: WslLinuxAccount): string {
  return account.name ?? `uid ${account.uid}`
}

/** Final until the user's Connect: an unpinned host's default account isn't the paired server's. */
export class WslHostAccountChangedError extends MiodHostUnsupportedError {
  readonly code = 'wsl_host_account_changed'
  constructor(
    readonly distro: string,
    readonly account: WslLinuxAccount
  ) {
    // Neutral: a reset identity looks the same; only Connect's search can tell the user changed.
    super(
      `The Mio server for ${distro}’s default Linux user (${accountName(account)}) isn’t the one ` +
        'this desktop paired with. Click Connect to look for it under the distro’s other Linux ' +
        'users, or remove the WSL host and add it again to use this one.'
    )
    this.name = 'WslHostAccountChangedError'
  }
}

/** Final: no Linux user in the distro holds the paired server, so only a fresh Add helps. */
export class WslHostPairedAccountMissingError extends MiodHostUnsupportedError {
  readonly code = 'wsl_host_paired_account_missing'
  constructor(distro: string) {
    super(
      `No Linux user in ${distro} runs the Mio server this desktop paired with (it was ` +
        'reinstalled, its identity was reset, or Mio couldn’t look as root). Remove the WSL host ' +
        'and add it again.'
    )
    this.name = 'WslHostPairedAccountMissingError'
  }
}
