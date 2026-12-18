import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import {
  CODEX_MINIMUM_SUPPORTED_VERSION,
  parseCodexCliVersion
} from '../../../shared/agent-launch/startup/codex-cli-installation'
import { directShellCommand } from './direct-ssh-workspace'

export function sshCodexCommand(root: string) {
  return directShellCommand(
    root,
    [
      'set +x',
      'export PATH="$PATH:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin"',
      'command -v codex >/dev/null || { echo "Install Codex CLI on the SSH server or add it to PATH." >&2; exit 127; }',
      'version=$(codex --version </dev/null) || exit 1',
      'printf "MIO_CODEX %s %s\\n" "$$" "$version"',
      'IFS= read -r activation || exit 1',
      '[ "$activation" = start ] || exit 1',
      'unset activation',
      'exec codex app-server'
    ].join('\n')
  )
}

export function sshCodexReady(line: string): number | null {
  const match = /^MIO_CODEX (\d+) (.+)$/.exec(line.trim())
  if (!match) {
    return null
  }
  const pid = Number(match[1])
  const version = parseCodexCliVersion(match[2])
  if (
    !Number.isSafeInteger(pid) ||
    pid <= 0 ||
    !version ||
    compareAppVersions(version, CODEX_MINIMUM_SUPPORTED_VERSION) < 0
  ) {
    throw new Error(
      `Codex ${CODEX_MINIMUM_SUPPORTED_VERSION} or newer is required on the SSH server.`
    )
  }
  return pid
}
