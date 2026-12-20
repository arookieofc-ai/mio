import { spawnProcess } from '@mio/process-host'
import { windowsSystem32Binary } from '@mio/process-host/windows-system-binary'
import { assertWslDistroAllowed } from '@mio/process-host/wsl-distro-allowlist'
import type { WindowsHostInteractiveLoginSpawn } from '../../providers/shell-launch/windows/windows-interactive-login-spawn'
import { admitSelfInitiatedTreeKill } from '../../pty/process-retirement/own-chromium-tree-kill-guard'
import { runCodexLoginSession, type CodexLoginChild } from './codex-login-session'
import type { HostAccountSignInChannel } from '../../../shared/agent-accounts/host-account-sign-in-types'
import { CODEX_LOGIN_CANCELLED_MESSAGE } from '../../../shared/agent-accounts/codex/codex-auth-errors'

const WINDOWS_LOGIN_TREE_KILL_TIMEOUT_MS = 5_000

function killLoginProcessTree(
  child: CodexLoginChild,
  interactiveLogin?: WindowsHostInteractiveLoginSpawn | null
): void {
  const pid = interactiveLogin?.getTerminationPid?.() ?? child.pid
  if (
    process.platform === 'win32' &&
    typeof pid === 'number' &&
    (child.exitCode ?? child.signalCode) === null &&
    admitSelfInitiatedTreeKill({
      pid,
      site: 'codex-account-login-teardown',
      scope: 'win-taskkill-tree'
    })
  ) {
    try {
      const taskkill = spawnProcess({
        program: windowsSystem32Binary('taskkill.exe'),
        args: ['/pid', String(pid), '/t', '/f'],
        stdio: 'ignore'
      })
      let finished = false
      const finish = (succeeded: boolean): void => {
        if (finished) {
          return
        }
        finished = true
        clearTimeout(taskkillTimeout)
        if (!succeeded) {
          child.kill()
        }
      }
      const taskkillTimeout = setTimeout(() => {
        taskkill.kill()
        finish(false)
      }, WINDOWS_LOGIN_TREE_KILL_TIMEOUT_MS)
      taskkill.once('error', () => finish(false))
      taskkill.once('close', (code) => finish(code === 0))
      return
    } catch {
      // If the tree already exited, still try signaling the direct child.
    }
  }
  child.kill()
}

export async function runCodexAccountLogin(
  managedHomePath: string,
  deviceChannel: HostAccountSignInChannel | undefined,
  options: {
    openWslAuthUrl: ((url: string) => void) | null
    setPendingLoginUrl: (url: string | null) => void
    setCancelPendingLogin: (cancel: (() => Promise<boolean>) | null) => void
  }
): Promise<void> {
  if (deviceChannel?.signal.aborted) {
    throw new Error(CODEX_LOGIN_CANCELLED_MESSAGE)
  }
  let cancelThisLogin: (() => Promise<boolean>) | null = null
  const cancelForChannel = (): void => {
    void cancelThisLogin?.()
  }
  deviceChannel?.signal.addEventListener('abort', cancelForChannel, { once: true })
  try {
    await runCodexLoginSession(managedHomePath, {
      wslCommand: windowsSystem32Binary('wsl.exe'),
      spawn: ({ command, args, env, stdio }) => {
        assertWslDistroAllowed(command, args)
        return spawnProcess({ program: command, args, stdio, env })
      },
      killProcessTree: killLoginProcessTree,
      setCancel: (cancel) => {
        options.setCancelPendingLogin(cancel)
        cancelThisLogin = cancel
      },
      onAuthUrl: (url) => options.setPendingLoginUrl(url),
      openWslAuthUrl: options.openWslAuthUrl,
      ...(deviceChannel
        ? {
            deviceAuth: {
              onPrompt: ({ url, userCode }) =>
                deviceChannel.onPrompt({ url, userCode, needsCode: false })
            }
          }
        : {})
    })
  } finally {
    deviceChannel?.signal.removeEventListener('abort', cancelForChannel)
    options.setCancelPendingLogin(null)
    options.setPendingLoginUrl(null)
  }
}
