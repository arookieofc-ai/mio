import { afterEach, describe, expect, it } from 'vitest'
import { agentCliUpdateDefinition } from './agent-cli-update-agents'

const SELF_UPDATE = { runnable: true, args: ['update'] }
const claude = agentCliUpdateDefinition('claude')
const STABLE_CASK = '/opt/homebrew/Caskroom/claude-code/2.1.326/claude'
const platform = process.platform

afterEach(() => {
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
})

describe('claude update plan', () => {
  it.each([
    [
      '/opt/homebrew/Caskroom/claude-code@latest/2.1.330/claude',
      { runnable: false, command: 'brew upgrade --cask claude-code@latest' }
    ],
    // `claude update` only reports whether a Homebrew install is current.
    [STABLE_CASK, { runnable: false, command: 'brew upgrade --cask claude-code' }],
    // A mise shim on PATH resolves into mise's own keg.
    ['/opt/homebrew/Cellar/mise/2026.11.0/bin/mise', SELF_UPDATE],
    [
      'C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe',
      { runnable: false, command: 'winget upgrade Anthropic.ClaudeCode' }
    ]
  ])('%s', (realPath, plan) => {
    expect(claude.plan('2.1.323', realPath)).toEqual(plan)
  })
})

describe('claude release source', () => {
  it.each([
    ['/nvm/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe', { kind: 'claude-npm' }],
    [
      'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe',
      { kind: 'claude-npm' }
    ],
    ['/Users/a/.local/share/claude/versions/2.1.339', { kind: 'claude' }],
    ['C:\\Users\\a\\.local\\bin\\claude.exe', { kind: 'claude' }],
    // A cask install compares with the version its cask serves.
    [STABLE_CASK, { kind: 'homebrew-cask', cask: 'claude-code' }],
    [
      '/opt/homebrew/Caskroom/claude-code@latest/2.1.332/claude',
      { kind: 'homebrew-cask', cask: 'claude-code@latest' }
    ]
  ])('%s', (realPath, source) => {
    expect(claude.latest('2.1.332', realPath)).toEqual(source)
  })
})

describe('mimo-code update plan', () => {
  const mimo = agentCliUpdateDefinition('mimo-code')

  it.each([
    [
      '/opt/homebrew/Cellar/mimo-code/0.1.18/bin/mimo',
      { runnable: false, command: 'brew upgrade mimo-code' }
    ],
    ['/opt/homebrew/Cellar/mise/2026.11.0/bin/mise', { runnable: true, args: ['upgrade'] }]
  ])('%s', (realPath, plan) => {
    expect(mimo.plan('0.1.15', realPath)).toEqual(plan)
  })
})

describe('hermes update plan', () => {
  const hermes = agentCliUpdateDefinition('hermes')

  it.each([
    [
      '/opt/homebrew/Cellar/hermes-agent/0.22.4_1/bin/hermes',
      'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash'
    ],
    ['/Users/a/.hermes/hermes-agent/venv/bin/hermes', 'hermes update']
  ])('%s', (realPath, command) => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
    expect(hermes.plan('0.22.4', realPath)).toEqual({ runnable: false, command })
  })
})
