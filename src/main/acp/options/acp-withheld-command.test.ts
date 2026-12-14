import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { HERMES_LAUNCH_SPEC } from '../../hermes/hermes-acp-launch-spec'
import { acpDispatchPrompt } from '../turns/acp-prompt-content'
import { isAcpWithheldCommand } from './acp-session-slash-command'
import { AcpStructuredOptions } from './acp-structured-options'

function message(text: string): AgentJournalMessageItem {
  return { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] }
}

it('matches withheld commands case-insensitively when filtering and rejecting sends', async () => {
  expect(isAcpWithheldCommand(HERMES_LAUNCH_SPEC.dialect, 'Reset')).toBe(true)

  const options = new AcpStructuredOptions(HERMES_LAUNCH_SPEC.dialect)
  options.adoptCommands(
    ['Reset', 'ResetNote', 'Resets'].map((name) => ({ name, description: name }))
  )
  expect(options.readCommands()?.map((command) => command.name)).toEqual(['ResetNote', 'Resets'])

  for (const text of ['/reset', '/Reset', '/RESET now']) {
    const result = await acpDispatchPrompt(message(text), {
      spec: HERMES_LAUNCH_SPEC,
      connection: {
        initialize: async () => {
          throw new Error('withheld command reached the agent')
        }
      },
      cwd: '/'
    })
    expect(Array.isArray(result)).toBe(false)
    expect(result).toMatchObject({ rejection: { kind: 'commandUnavailable' } })
  }
})
