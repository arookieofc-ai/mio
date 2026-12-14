import { describe, expect, it } from 'vitest'
import { createHarnessPolicyFromPreset } from './harness-policy'
import { applyDetectedRepoProfile, profileRepoChecks } from './repo-check-profiler'

describe('profileRepoChecks', () => {
  it('detects pnpm scripts and skips placeholder or watch-mode tests', () => {
    const profile = profileRepoChecks({
      rootEntries: ['package.json', 'pnpm-lock.yaml'],
      packageJsonText: JSON.stringify({
        scripts: {
          tc: 'tsc --noEmit',
          lint: 'oxlint',
          'check:changed': 'node scripts/check-changed.mjs',
          test: 'vitest'
        }
      })
    })
    expect(profile.ecosystem).toBe('node')
    expect(profile.preCommitCommands).toEqual(['pnpm run tc', 'pnpm run lint'])
    expect(profile.verifyCommand).toBe('pnpm run check:changed')
    expect(profile.checks.map((check) => check.kind)).toEqual(['verify', 'typecheck', 'lint'])
  })

  it('detects Rust and Go toolchains without manifest contents', () => {
    const rust = profileRepoChecks({ rootEntries: ['Cargo.toml', 'src'] })
    expect(rust.ecosystem).toBe('rust')
    expect(rust.preCommitCommands).toEqual(['cargo check --all-targets'])
    expect(rust.verifyCommand).toBe('cargo test')

    const go = profileRepoChecks({ rootEntries: ['go.mod', 'main.go'] })
    expect(go.ecosystem).toBe('go')
    expect(go.preCommitCommands).toEqual(['go vet ./...'])
    expect(go.verifyCommand).toBe('go test ./...')
  })

  it('detects uv-managed Python checks from pyproject.toml', () => {
    const profile = profileRepoChecks({
      rootEntries: ['pyproject.toml', 'uv.lock'],
      pyprojectTomlText: '[tool.ruff]\n[tool.mypy]\n[tool.pytest.ini_options]\n'
    })
    expect(profile.ecosystem).toBe('python')
    expect(profile.preCommitCommands).toEqual(['uv run ruff check .', 'uv run mypy .'])
    expect(profile.verifyCommand).toBe('uv run pytest')
  })

  it('fills empty preCommitGate commands without overriding explicit commands or off mode', () => {
    const profile = profileRepoChecks({ rootEntries: ['go.mod'] })
    const standard = applyDetectedRepoProfile(createHarnessPolicyFromPreset('standard'), profile)
    expect(standard.rules.preCommitGate.commands).toEqual(['go vet ./...'])

    const explicit = createHarnessPolicyFromPreset('standard')
    explicit.rules.preCommitGate.commands = ['custom-check']
    expect(applyDetectedRepoProfile(explicit, profile).rules.preCommitGate.commands).toEqual([
      'custom-check'
    ])

    const off = applyDetectedRepoProfile(createHarnessPolicyFromPreset('off'), profile)
    expect(off.rules.preCommitGate.commands).toEqual([])
  })
})
