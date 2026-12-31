import { afterEach, expect, it, vi } from 'vitest'
import { agentLaunchQuotingShell } from './agent-launch-runtime'
import { resolveAgentStartupPlanInputs } from './agent-startup-plan-inputs'
import { buildAgentResumeStartupPlan } from './tui-agent-resume-startup'
import { buildAgentStartupPlan } from './tui-agent-startup'

const COMSPEC = 'C:\\Windows\\System32\\cmd.exe'
const MODEL = 'openkodo/deepseek-v4.1-flash-1214'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('quotes a fresh Codex cmd launch for the PTY fallback shell', () => {
  vi.stubEnv('COMSPEC', COMSPEC)
  const shell = agentLaunchQuotingShell({
    platform: 'win32',
    pty: { shellOverride: undefined, terminalWindowsWslDistro: null }
  })
  const plan = buildAgentStartupPlan({
    agent: 'codex',
    prompt: '',
    allowEmptyPromptLaunch: true,
    cmdOverrides: {},
    platform: 'win32',
    shell,
    sessionOptions: { model: MODEL },
    sessionOptionsOverrideAgentArgs: true,
    suppressStartupUpdatePrompt: true
  })

  expect(shell).toBe('cmd')
  expect(plan?.launchCommand).toBe(`codex "-c" "check_for_update_on_startup=false" "-m" "${MODEL}"`)
  expect(plan?.launchCommand).not.toMatch(/'[^']*'/)
})

it('resolves the same cmd fallback when startup settings omit the Windows shell', () => {
  vi.stubEnv('COMSPEC', COMSPEC)
  const inputs = resolveAgentStartupPlanInputs({
    agent: 'codex',
    settings: { agentPermissionDefault: 'own' },
    platform: 'win32',
    isRemote: false,
    shell: undefined,
    sessionOptions: { model: MODEL },
    suppressStartupUpdatePrompt: true
  })
  const plan = buildAgentStartupPlan({
    ...inputs,
    prompt: '',
    allowEmptyPromptLaunch: true
  })

  expect(plan?.launchCommand).toBe(`codex "-c" "check_for_update_on_startup=false" "-m" "${MODEL}"`)
  expect(plan?.launchCommand).not.toMatch(/'[^']*'/)
})

it('quotes a resumed Codex launch without PowerShell single quotes for cmd', () => {
  vi.stubEnv('COMSPEC', COMSPEC)
  const shell = agentLaunchQuotingShell({
    platform: 'win32',
    pty: { shellOverride: undefined, terminalWindowsWslDistro: null }
  })
  const plan = buildAgentResumeStartupPlan({
    agent: 'codex',
    providerSession: { key: 'session_id', id: 'thread-1' },
    cmdOverrides: {},
    platform: 'win32',
    shell
  })

  expect(plan?.launchCommand).toBe(
    'codex "-c" "check_for_update_on_startup=false" "resume" "thread-1"'
  )
  expect(plan?.launchCommand).not.toMatch(/'[^']*'/)
})
