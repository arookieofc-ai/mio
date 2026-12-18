import { describe, expect, it } from 'vitest'
import { checkAgentLaunchModelPreferences } from './agent-launch-model-preferences'
import { resolveAgentSessionOptionLaunch } from '../../agent-session/options/launch/agent-session-option-launch'
import { sourceControlActionOptions } from '../../source-control/ai/recipes/source-control-action-options'

describe('checkAgentLaunchModelPreferences for OpenCode efforts', () => {
  it('accepts OpenCode variant efforts without leaking static picker options or argv claims', () => {
    for (const effort of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'default']) {
      expect(
        checkAgentLaunchModelPreferences({
          agent: 'opencode',
          model: 'openai/gpt-6.3-astra',
          effort,
          openCodeModelLaunchSupported: true
        })
      ).toEqual({ preferences: { model: 'openai/gpt-6.3-astra', effort } })
    }
    expect(
      resolveAgentSessionOptionLaunch(
        'opencode',
        { model: 'openai/gpt-6.3-astra', effort: 'xhigh' },
        [],
        false
      )
    ).toEqual({
      args: ['--model', 'openai/gpt-6.3-astra'],
      appliedValues: { model: 'openai/gpt-6.3-astra' }
    })
    expect(sourceControlActionOptions('opencode', 'openai/gpt-6.3-astra')).toEqual([])
  })

  it('refuses unknown OpenCode efforts and #variant models combined with --effort', () => {
    const unknownEffort = checkAgentLaunchModelPreferences({
      agent: 'opencode',
      model: 'openai/gpt-6.3-astra',
      effort: 'ultra',
      openCodeModelLaunchSupported: true
    })
    expect('refusal' in unknownEffort && unknownEffort.refusal.code).toBe('invalid_argument')

    const duplicateVariant = checkAgentLaunchModelPreferences({
      agent: 'opencode',
      model: 'openai/gpt-6.3-astra#high',
      effort: 'xhigh',
      openCodeModelLaunchSupported: true
    })
    expect('refusal' in duplicateVariant && duplicateVariant.refusal.code).toBe('invalid_argument')
  })
})
