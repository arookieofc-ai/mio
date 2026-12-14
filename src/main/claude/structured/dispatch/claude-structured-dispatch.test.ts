import { describe, expect, it } from 'vitest'
import { ClaudeSlashCommandCatalog } from '../../command-catalog/claude-slash-command-catalog'
import {
  ClaudeDispatchContentError,
  rejectClaudeBuiltinReset
} from './claude-structured-dispatch-content'

function checkReset(commands: ClaudeSlashCommandCatalog, text: string) {
  return () => rejectClaudeBuiltinReset([{ type: 'text', text }], commands)
}

describe('Claude session-resetting slash commands', () => {
  it('rejects only complete reset commands at the start of the prompt', () => {
    const commands = new ClaudeSlashCommandCatalog()

    for (const text of [
      '/clear',
      '/clear extra',
      '/clear\nfollow-up',
      '/reset',
      '/reset now',
      '/new',
      '/new topic'
    ]) {
      expect(checkReset(commands, text)).toThrow(ClaudeDispatchContentError)
    }
    for (const text of ['/CLEAR', ' /clear', '/clearx', 'please explain /clear']) {
      expect(checkReset(commands, text)).not.toThrow()
    }
  })

  it('admits a reset name only when descriptors list a user command of that name', () => {
    const commands = new ClaudeSlashCommandCatalog()
    commands.observe({
      type: 'system',
      subtype: 'init',
      slash_commands: ['clear', 'new', 'reset']
    })
    expect(checkReset(commands, '/new')).toThrow(ClaudeDispatchContentError)

    commands.observe({
      type: 'system',
      subtype: 'commands_changed',
      commands: [
        { name: 'clear', builtin: true },
        { name: 'reset', builtin: true },
        { name: 'new', description: 'Start a feature branch' }
      ]
    })
    expect(checkReset(commands, '/new topic')).not.toThrow()
    expect(checkReset(commands, '/clear')).toThrow(ClaudeDispatchContentError)
    expect(checkReset(commands, '/reset')).toThrow(ClaudeDispatchContentError)
  })
})
