/** WSL hosts are on by default; `0`, `false`, `off` or `no` closes the gate for a launch. Main/preload agree through the same launch environment. */
export const WSL_HOSTS_INTERNAL_GATE_ENV = 'MIO_INTERNAL_WSL_HOSTS'

const GATE_OFF_VALUES = new Set(['0', 'false', 'off', 'no'])

export function isWslHostsInternalGateOpen(
  env: Readonly<Record<string, string | undefined>>
): boolean {
  const value = env[WSL_HOSTS_INTERNAL_GATE_ENV]
  if (value === undefined) {
    return true
  }
  // cmd.exe's `set NAME="0"` keeps the quotes in the value.
  const word = value
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .trim()
    .toLowerCase()
  return !GATE_OFF_VALUES.has(word)
}

/**
 * `open`: everything. `serve-only`: the gate is closed, but a saved host or a move journal exists,
 * so its projects stay reachable while nothing new is added or moved. `closed`: no WSL host surface.
 */
export type WslHostsGateState = 'open' | 'serve-only' | 'closed'

export function resolveWslHostsGateState(facts: {
  gateOpen: boolean
  hasSavedWslHost: boolean
  hasWslMoveCutover: boolean
}): WslHostsGateState {
  if (facts.gateOpen) {
    return 'open'
  }
  return facts.hasSavedWslHost || facts.hasWslMoveCutover ? 'serve-only' : 'closed'
}

// Main records serve-only here so shared readers in its process agree; other processes never set it.
let serveOnlyNoted = false
// Main records a remote policy block the same way: it closes the internal gate for the run.
let policyBlockNoted = false

/**
 * Main publishes its resolved state here so the processes it spawns (CLI, servers, terminals) read
 * the gate as main does: they inherit the internal gate env var but neither note above.
 */
export const WSL_HOSTS_GATE_STATE_ENV = 'MIO_WSL_HOSTS_GATE_STATE'
// True once this process resolved the gate itself; an inherited value is then a parent's, so stale.
let resolvedHere = false

export function publishWslHostsGateState(state: WslHostsGateState): void {
  resolvedHere = true
  serveOnlyNoted = state === 'serve-only'
  policyBlockNoted = state === 'closed'
  process.env[WSL_HOSTS_GATE_STATE_ENV] = state
}

function inheritedGateState(
  env: Readonly<Record<string, string | undefined>>
): WslHostsGateState | null {
  const value = env[WSL_HOSTS_GATE_STATE_ENV]
  return value === 'open' || value === 'serve-only' || value === 'closed' ? value : null
}

/** Open, or main found saved WSL work behind the closed gate. */
export function isWslHostsServing(env: Readonly<Record<string, string | undefined>>): boolean {
  const inherited = resolvedHere ? null : inheritedGateState(env)
  if (inherited) {
    return inherited !== 'closed'
  }
  return (isWslHostsInternalGateOpen(env) && !policyBlockNoted) || serveOnlyNoted
}
