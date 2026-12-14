import type { HarnessPolicy } from './harness-policy'

export type DetectedCheckKind = 'typecheck' | 'lint' | 'test' | 'verify'
export type DetectedRepoEcosystem = 'node' | 'rust' | 'go' | 'python' | 'make' | 'unknown'

export type DetectedRepoCheck = {
  kind: DetectedCheckKind
  label: string
  command: string
  source: string
}

export type DetectedRepoProfile = {
  ecosystem: DetectedRepoEcosystem
  checks: DetectedRepoCheck[]
  preCommitCommands: string[]
  verifyCommand: string | null
}

export type RepoProfileInputs = {
  rootEntries: readonly string[]
  packageJsonText?: string
  pyprojectTomlText?: string
  makefileText?: string
}

const EMPTY_PROFILE: DetectedRepoProfile = {
  ecosystem: 'unknown',
  checks: [],
  preCommitCommands: [],
  verifyCommand: null
}

function pickNodePackageManager(
  entries: ReadonlySet<string>,
  packageManagerField?: unknown
): 'pnpm' | 'bun' | 'yarn' | 'npm' {
  if (entries.has('pnpm-lock.yaml')) {
    return 'pnpm'
  }
  if (entries.has('bun.lock') || entries.has('bun.lockb')) {
    return 'bun'
  }
  if (entries.has('yarn.lock')) {
    return 'yarn'
  }
  if (typeof packageManagerField === 'string') {
    for (const pm of ['pnpm', 'bun', 'yarn'] as const) {
      if (packageManagerField.startsWith(`${pm}@`)) {
        return pm
      }
    }
  }
  return 'npm'
}

function isPlaceholderOrWatchScript(scriptBody: string): boolean {
  const trimmed = scriptBody.trim()
  // Bare watch-mode runners never exit on their own in non-interactive gates.
  return (
    !trimmed ||
    /no test specified/i.test(trimmed) ||
    /^(?:vitest|jest)(?:\s+--watch)?$/i.test(trimmed)
  )
}

function findFirstScript(
  scripts: Record<string, string>,
  candidates: readonly string[],
  skipWatch = false
): string | null {
  for (const name of candidates) {
    const body = scripts[name]
    if (
      typeof body === 'string' &&
      body.trim() &&
      !(skipWatch && isPlaceholderOrWatchScript(body))
    ) {
      return name
    }
  }
  return null
}

function buildProfile(
  ecosystem: DetectedRepoEcosystem,
  checks: DetectedRepoCheck[]
): DetectedRepoProfile {
  const fast = checks
    .filter((item) => item.kind === 'typecheck' || item.kind === 'lint')
    .map((item) => item.command)
  const verify = checks.find((item) => item.kind === 'verify')?.command
  const test = checks.find((item) => item.kind === 'test')?.command
  return {
    ecosystem,
    checks,
    preCommitCommands: fast.length > 0 ? fast : verify ? [verify] : test ? [test] : [],
    verifyCommand: verify ?? test ?? fast[0] ?? null
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function profileNodeRepo(
  entries: ReadonlySet<string>,
  packageJsonText: string
): DetectedRepoProfile {
  let parsed: unknown
  try {
    parsed = JSON.parse(packageJsonText)
  } catch {
    return EMPTY_PROFILE
  }
  if (!isPlainObject(parsed)) {
    return EMPTY_PROFILE
  }
  const scripts: Record<string, string> = {}
  if (isPlainObject(parsed.scripts)) {
    for (const [key, value] of Object.entries(parsed.scripts)) {
      if (typeof value === 'string') {
        scripts[key] = value
      }
    }
  }
  const pm = pickNodePackageManager(entries, parsed.packageManager)
  const checks: DetectedRepoCheck[] = []
  const candidates: [DetectedCheckKind, readonly string[], boolean][] = [
    ['verify', ['check:changed', 'verify', 'ci:check'], false],
    ['typecheck', ['tc', 'typecheck', 'type-check', 'check-types', 'ts:check'], false],
    ['lint', ['lint', 'check:lint', 'oxlint', 'eslint'], false],
    ['test', ['test:changed', 'test:unit', 'test'], true]
  ]
  for (const [kind, names, skipWatch] of candidates) {
    const script = findFirstScript(scripts, names, skipWatch)
    if (script) {
      checks.push({ kind, label: script, command: `${pm} run ${script}`, source: 'package.json' })
    }
  }
  return buildProfile('node', checks)
}

function profilePythonRepo(
  entries: ReadonlySet<string>,
  pyprojectTomlText?: string
): DetectedRepoProfile {
  const prefix = entries.has('uv.lock')
    ? 'uv run '
    : entries.has('poetry.lock')
      ? 'poetry run '
      : ''
  const text = pyprojectTomlText ?? ''
  const source = entries.has('pyproject.toml') ? 'pyproject.toml' : 'pytest.ini'
  const checks: DetectedRepoCheck[] = []

  if (/\[tool\.ruff\b/i.test(text) || entries.has('ruff.toml') || entries.has('.ruff.toml')) {
    checks.push({
      kind: 'lint',
      label: 'ruff',
      command: `${prefix}ruff check .`,
      source: entries.has('ruff.toml') ? 'ruff.toml' : source
    })
  }
  if (/\[tool\.mypy\b/i.test(text) || entries.has('mypy.ini')) {
    checks.push({
      kind: 'typecheck',
      label: 'mypy',
      command: `${prefix}mypy .`,
      source: entries.has('mypy.ini') ? 'mypy.ini' : source
    })
  } else if (/\[tool\.pyright\b/i.test(text) || entries.has('pyrightconfig.json')) {
    checks.push({
      kind: 'typecheck',
      label: 'pyright',
      command: `${prefix}pyright`,
      source: entries.has('pyrightconfig.json') ? 'pyrightconfig.json' : source
    })
  }
  if (
    /\[tool\.pytest\b/i.test(text) ||
    /\bpytest\b/i.test(text) ||
    entries.has('pytest.ini') ||
    entries.has('conftest.py')
  ) {
    checks.push({ kind: 'test', label: 'pytest', command: `${prefix}pytest`, source })
  }
  return buildProfile('python', checks)
}

function profileMakefile(makefileText: string): DetectedRepoProfile {
  const targets = new Set<string>()
  for (const line of makefileText.split(/\r?\n/)) {
    const match = /^([a-zA-Z0-9_.-]+)\s*:(?!=)/.exec(line)
    if (match?.[1] && !match[1].startsWith('.')) {
      targets.add(match[1])
    }
  }
  const checks: DetectedRepoCheck[] = []
  const map: [DetectedCheckKind, string][] = [
    ['verify', 'check'],
    ['typecheck', 'typecheck'],
    ['lint', 'lint'],
    ['test', 'test']
  ]
  for (const [kind, target] of map) {
    if (targets.has(target)) {
      checks.push({ kind, label: target, command: `make ${target}`, source: 'Makefile' })
    }
  }
  return buildProfile('make', checks)
}

export function profileRepoChecks(inputs: RepoProfileInputs): DetectedRepoProfile {
  const entries = new Set(inputs.rootEntries)
  if (entries.has('package.json') && inputs.packageJsonText) {
    return profileNodeRepo(entries, inputs.packageJsonText)
  }
  if (entries.has('Cargo.toml')) {
    return {
      ecosystem: 'rust',
      checks: [
        {
          kind: 'typecheck',
          label: 'cargo check',
          command: 'cargo check --all-targets',
          source: 'Cargo.toml'
        },
        {
          kind: 'lint',
          label: 'cargo clippy',
          command: 'cargo clippy --all-targets',
          source: 'Cargo.toml'
        },
        { kind: 'test', label: 'cargo test', command: 'cargo test', source: 'Cargo.toml' }
      ],
      preCommitCommands: ['cargo check --all-targets'],
      verifyCommand: 'cargo test'
    }
  }
  if (entries.has('go.mod')) {
    return buildProfile('go', [
      { kind: 'lint', label: 'go vet', command: 'go vet ./...', source: 'go.mod' },
      { kind: 'test', label: 'go test', command: 'go test ./...', source: 'go.mod' }
    ])
  }
  if (
    entries.has('pyproject.toml') ||
    entries.has('pytest.ini') ||
    entries.has('ruff.toml') ||
    entries.has('mypy.ini') ||
    entries.has('pyrightconfig.json')
  ) {
    return profilePythonRepo(entries, inputs.pyprojectTomlText)
  }
  if (entries.has('Makefile') && inputs.makefileText) {
    return profileMakefile(inputs.makefileText)
  }
  return EMPTY_PROFILE
}

/** Fill empty pre-commit gate commands from detected repo checks without overriding explicit user config. */
export function applyDetectedRepoProfile(
  policy: HarnessPolicy,
  profile: DetectedRepoProfile | null | undefined
): HarnessPolicy {
  if (
    !profile ||
    profile.preCommitCommands.length === 0 ||
    policy.rules.preCommitGate.mode === 'off' ||
    policy.rules.preCommitGate.commands.length > 0
  ) {
    return policy
  }
  return {
    ...policy,
    rules: {
      ...policy.rules,
      preCommitGate: {
        ...policy.rules.preCommitGate,
        commands: [...profile.preCommitCommands]
      }
    }
  }
}
