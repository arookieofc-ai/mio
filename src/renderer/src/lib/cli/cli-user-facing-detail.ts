import { translate } from '@/i18n/i18n'

type CliDetail = {
  test: RegExp | string
  key: string
  fallback: string
  vars?: (match: RegExpMatchArray | null, raw: string) => Record<string, string | number>
}
function pattern(test: RegExp, key: string, fallback: string, vars?: CliDetail['vars']): CliDetail {
  return { test, key, fallback, ...(vars ? { vars } : {}) }
}
const exact = (key: string, fallback: string): CliDetail => ({ test: fallback, key, fallback })

const KNOWN_CLI_DETAILS: CliDetail[] = [
  exact(
    'auto.lib.cli.detail.devLauncherOnly',
    'Development mode uses a generated launcher for validation only.'
  ),
  exact(
    'auto.lib.cli.detail.launcherMissing',
    'The bundled CLI launcher is missing from this Mio build.'
  ),
  exact(
    'auto.lib.cli.detail.platformUnsupported',
    'CLI registration is not implemented on this platform.'
  ),
  exact(
    'auto.lib.cli.detail.registrationUnavailable',
    'CLI registration is unavailable on this build.'
  ),
  exact('auto.lib.cli.detail.wslRegistrationUnavailable', 'WSL CLI registration is unavailable.'),
  exact('auto.lib.cli.detail.wslWindowsOnly', 'WSL CLI registration is only available on Windows.'),
  exact('auto.lib.cli.detail.noWslDistro', 'No WSL distribution is available.'),
  exact('auto.lib.cli.detail.windowsLauncherMissing', 'The Windows Mio CLI launcher is missing.'),
  exact('auto.lib.cli.detail.wslHomeUnresolved', 'Unable to resolve the WSL home directory.'),
  exact('auto.lib.cli.detail.wslDistroUnreachable', 'Could not reach the WSL distro. Try again.'),
  exact(
    'auto.lib.cli.detail.wslInteropUnavailable',
    'WSL Windows interop is unavailable; Mio cannot launch the Windows CLI from WSL.'
  ),
  exact(
    'auto.lib.cli.detail.windowsPathCheckFailed',
    'The Mio launcher exists, but Mio could not check your Windows user PATH.'
  ),
  pattern(
    /WSL command timed out after (\d+)ms\.?/i,
    'auto.lib.cli.detail.wslCommandTimedOut',
    'WSL command timed out after {{ms}}ms.',
    (match) => ({ ms: match?.[1] ?? '10000' })
  ),
  pattern(
    /Windows PATH command timed out after (\d+)ms\.?/i,
    'auto.lib.cli.detail.windowsPathTimedOut',
    'Windows PATH command timed out after {{ms}}ms.',
    (match) => ({ ms: match?.[1] ?? '10000' })
  ),
  pattern(
    /^EACCES:\s*permission denied,\s*readlink\s+['"](.+)['"]$/i,
    'auto.lib.cli.detail.readlinkPermissionDenied',
    'Mio does not have permission to inspect {{path}}. Check the path and its parent directory permissions, then try again.',
    (match) => ({ path: match?.[1] ?? 'mio' })
  ),
  pattern(
    /Registered at (.+)\.?$/,
    'auto.lib.cli.detail.registeredAt',
    'Registered at {{path}}.',
    (match) => ({ path: (match?.[1] ?? '').replace(/\.$/, '') })
  ),
  pattern(
    /Registered in (.+) at (.+)\.?$/,
    'auto.lib.cli.detail.registeredInDistroAt',
    'Registered in {{distro}} at {{path}}.',
    (match) => ({
      distro: match?.[1] ?? '',
      path: (match?.[2] ?? '').replace(/\.$/, '')
    })
  ),
  pattern(
    /(.+) exists but is not an Mio launcher script\.?$/,
    'auto.lib.cli.detail.notMioLauncherScript',
    '{{path}} exists but is not a Mio launcher script.',
    (match) => ({ path: match?.[1] ?? '' })
  ),
  pattern(
    /(.+) exists but is not an Mio symlink\.?$/,
    'auto.lib.cli.detail.notMioSymlink',
    '{{path}} exists but is not a Mio symlink.',
    (match) => ({ path: match?.[1] ?? '' })
  ),
  pattern(
    /(.+) points to a different launcher\.?$/,
    'auto.lib.cli.detail.differentLauncher',
    '{{path}} points to a different launcher.',
    (match) => ({ path: match?.[1] ?? '' })
  ),
  pattern(
    /(.+) contains an older Mio launcher\.?$/,
    'auto.lib.cli.detail.olderLauncher',
    '{{path}} contains an older Mio launcher.',
    (match) => ({ path: match?.[1] ?? '' })
  ),
  pattern(
    /^(.+) cannot be read\. Register again to repair it\.?$/i,
    'auto.lib.cli.detail.unreadableSymlink',
    '{{path}} cannot be read. Register again to repair it.',
    (match) => ({ path: match?.[1] ?? 'mio' })
  )
]

function stripElectronInvokePrefix(raw: string): string {
  const match = raw.match(/Error invoking remote method '[^']+': Error:\s*(.+)$/s)
  return match?.[1]?.trim() || raw
}

/** Path may be blank when status is still resolving — keep a usable command token. */
function registerPathToken(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? ''
  return trimmed.length > 0 ? trimmed : 'mio'
}

/** Map stable English "Register … to use Mio from …" status details. */
function formatRegisterCliDetail(normalized: string): string | null {
  const wsl = normalized.match(/^Register\s*(.*?)\s+to use Mio from WSL\.?$/i)
  if (wsl) {
    return translate(
      'auto.lib.cli.detail.registerForWsl',
      'Register {{path}} to use Mio from WSL.',
      { path: registerPathToken(wsl[1]) }
    )
  }
  const terminal = normalized.match(/^Register\s*(.*?)\s+to use Mio from the terminal\.?$/i)
  if (terminal) {
    return translate(
      'auto.lib.cli.detail.registerForTerminal',
      'Register {{path}} to use Mio from the terminal.',
      { path: registerPathToken(terminal[1]) }
    )
  }
  const windowsShell = normalized.match(
    /^Register\s*(.*?)\s+to use Mio from Command Prompt or PowerShell\.?$/i
  )
  if (windowsShell) {
    return translate(
      'auto.lib.cli.detail.registerForWindowsShell',
      'Register {{path}} to use Mio from Command Prompt or PowerShell.',
      { path: registerPathToken(windowsShell[1]) }
    )
  }
  return null
}

export function formatCliUserFacingDetail(raw: string | null | undefined): string {
  if (!raw?.trim()) {
    return ''
  }
  const normalized = stripElectronInvokePrefix(raw.trim())
  const registerCopy = formatRegisterCliDetail(normalized)
  if (registerCopy) {
    return registerCopy
  }
  for (const known of KNOWN_CLI_DETAILS) {
    if (typeof known.test === 'string') {
      if (normalized === known.test || normalized.includes(known.test)) {
        return translate(known.key, known.fallback)
      }
      continue
    }
    const match = normalized.match(known.test)
    if (match) {
      return translate(known.key, known.fallback, known.vars?.(match, normalized))
    }
  }
  return normalized
}
