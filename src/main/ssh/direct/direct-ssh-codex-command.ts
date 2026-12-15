import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import {
  CODEX_MINIMUM_SUPPORTED_VERSION,
  parseCodexCliVersion
} from '../../../shared/agent-launch/startup/codex-cli-installation'
import { directShellCommand } from './direct-ssh-workspace'

export type SshCodexGateway = { remotePort: number; model: string }

export function sshCodexCommand(root: string, gateway?: SshCodexGateway) {
  const args = ['codex']
  if (gateway) {
    const url = `http://127.0.0.1:${gateway.remotePort}/v1`
    args.push(
      '-c',
      'model_provider="mio_ssh"',
      '-c',
      `model_providers.mio_ssh={name="Magpie",base_url="${url}",wire_api="responses",env_key="MIO_SSH_INFERENCE_KEY",supports_websockets=false}`,
      '-c',
      `model=${JSON.stringify(gateway.model)}`
    )
  }
  args.push('app-server')
  return directShellCommand(
    root,
    [
      'set +x',
      'export PATH="$PATH:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin"',
      'command -v codex >/dev/null || { echo "Install Codex CLI on the SSH server or add it to PATH." >&2; exit 127; }',
      'version=$(codex --version </dev/null) || exit 1',
      'printf "MIO_CODEX %s %s\\n" "$$" "$version"',
      // No token in argv, shell history, or the SSH command itself.
      'IFS= read -r activation || exit 1',
      gateway
        ? 'export MIO_SSH_INFERENCE_KEY="$activation"'
        : '[ "$activation" = start ] || exit 1',
      'unset activation',
      `exec ${args.map(quotePosixShell).join(' ')}`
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
