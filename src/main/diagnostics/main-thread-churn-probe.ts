export const MAIN_THREAD_DIAGNOSTICS_ENV = 'MIO_MAIN_THREAD_DIAGNOSTICS'

export function isMainThreadDiagnosticsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[MAIN_THREAD_DIAGNOSTICS_ENV] === '1'
}

// Skip Git global options together with their separate values.
const GIT_VALUE_FLAGS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--exec-path'])

// Operand-based CLIs would fragment aggregation if bucketed by their first positional.
const SUBCOMMAND_BINARIES = new Set(['git', 'gh', 'glab'])

// Accept both path separators even when classifying foreign-platform commands.
function binaryName(command: string): string {
  const leaf = command.split(/[\\/]/).pop() ?? command
  return leaf.replace(/\.exe$/i, '').toLowerCase()
}

export function classifySubprocessCommand(command: string, args: readonly string[]): string {
  let binary = binaryName(command)
  const rest = [...args]
  let start = 0
  if (binary === 'wsl') {
    // Accept external WSL invocations using -- or -e as well as Mio's --exec.
    while (start < rest.length) {
      const arg = rest[start++]
      if (arg === '--' || arg === '--exec' || arg === '-e') {
        break
      }
    }
    const unwrapped = start < rest.length ? rest[start++] : undefined
    if (!unwrapped) {
      return 'wsl'
    }
    binary = binaryName(unwrapped)
  }
  if (!SUBCOMMAND_BINARIES.has(binary)) {
    return binary
  }
  for (let i = start; i < rest.length; i++) {
    const arg = rest[i]
    if (!arg.startsWith('-')) {
      return arg ? `${binary} ${arg.slice(0, 40)}` : binary
    }
    if (binary === 'git' && GIT_VALUE_FLAGS.has(arg)) {
      i++
    }
  }
  return binary
}

export type SubprocessSpawnStats = {
  count: number
  // Async launches measure spawn initiation; synchronous launches measure the entire run.
  blockMsTotal: number
  blockMsMax: number
}

const spawnStatsByCommand = new Map<string, SubprocessSpawnStats>()

export function recordSubprocessSpawn(
  command: string,
  args: readonly string[],
  blockMs: number
): void {
  if (!isMainThreadDiagnosticsEnabled()) {
    return
  }
  const key = classifySubprocessCommand(command, args)
  const stats = spawnStatsByCommand.get(key)
  if (stats) {
    stats.count++
    stats.blockMsTotal += blockMs
    stats.blockMsMax = Math.max(stats.blockMsMax, blockMs)
  } else {
    spawnStatsByCommand.set(key, { count: 1, blockMsTotal: blockMs, blockMsMax: blockMs })
  }
}
