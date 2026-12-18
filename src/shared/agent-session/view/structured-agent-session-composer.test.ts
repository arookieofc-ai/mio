import { describe, expect, it } from 'vitest'
import type { DiscoveredSkill } from '../../skills/discovery/skills'
import type { AgentSessionConversationCommand } from '../conversation-context/agent-session-conversation-command'
import { nativeChatPickerCommands } from '../../native-chat/input/commands/native-chat-skill-visibility'
import { buildNativeChatPickerItems } from '../../native-chat/input/composer/native-chat-picker-items'
import {
  dispatchStructuredAgentSessionComposerCommand,
  isStructuredAgentSessionComposerCommand,
  isStructuredAgentSessionHostCommand,
  structuredAgentSessionCommandChangesConversation,
  type StructuredAgentSessionComposerOptions
} from './structured-agent-session-composer'
import { structuredSessionSlashCommands } from './structured-agent-session-slash-menu'

function makeController(overrides: Partial<StructuredAgentSessionComposerOptions> = {}): {
  controller: StructuredAgentSessionComposerOptions
  ran: { command: AgentSessionConversationCommand; instructions?: string }[]
} {
  const ran: { command: AgentSessionConversationCommand; instructions?: string }[] = []
  return {
    ran,
    controller: {
      agent: 'antigravity',
      snapshot: [],
      conversationCommands: ['clear'],
      invokeAction: async () => false,
      setOption: async () => false,
      runConversationCommand: async (command, instructions) => {
        ran.push({ command, instructions })
        return { accepted: true, error: null }
      },
      ...overrides
    }
  }
}

describe('/new alias for clear', () => {
  it('resolves /new to host clear on antigravity and codex without claiming other agents', async () => {
    for (const agent of ['antigravity', 'codex'] as const) {
      expect(isStructuredAgentSessionComposerCommand('/new', agent, [])).toBe(true)
      expect(structuredAgentSessionCommandChangesConversation('/new', agent)).toBe(true)

      const { controller, ran } = makeController({ agent })
      expect(await dispatchStructuredAgentSessionComposerCommand('/NEW', controller)).toEqual({
        handled: true,
        accepted: true,
        error: null
      })
      expect(ran).toEqual([{ command: 'clear', instructions: undefined }])
    }

    for (const agent of [
      'claude',
      'openclaude',
      'opencode',
      'opencode2',
      'cursor',
      'grok'
    ] as const) {
      expect(isStructuredAgentSessionComposerCommand('/new', agent, [])).toBe(false)
      const { controller, ran } = makeController({ agent })
      expect(await dispatchStructuredAgentSessionComposerCommand('/new', controller)).toEqual({
        handled: false,
        accepted: false,
        error: null
      })
      expect(ran).toEqual([])
    }
  })

  it('refuses arguments and unsupported hosts using the typed /new name', async () => {
    const withArgs = makeController({ agent: 'antigravity' })
    expect(
      await dispatchStructuredAgentSessionComposerCommand('/new extra', withArgs.controller)
    ).toMatchObject({
      handled: true,
      accepted: false,
      errorCode: 'commandTakesNoArguments',
      errorParams: { name: 'new' }
    })
    expect(withArgs.ran).toEqual([])

    const noClear = makeController({ agent: 'antigravity', conversationCommands: [] })
    expect(
      await dispatchStructuredAgentSessionComposerCommand('/new', noClear.controller)
    ).toMatchObject({
      handled: true,
      accepted: false,
      errorCode: 'commandUnsupportedByHost',
      errorParams: { name: 'new' }
    })
    expect(noClear.ran).toEqual([])
  })

  it('surfaces host-owned /new in the slash menu only when clear is available and preserves namesake skills', () => {
    for (const agent of ['antigravity', 'codex'] as const) {
      const commands = structuredSessionSlashCommands(
        agent,
        ['clear'],
        [{ name: 'new', kind: 'command', description: 'Agent new' }]
      )
      expect(commands.filter((entry) => entry.name === 'new')).toEqual([
        { name: 'new', description: 'Start a new chat', mioOwned: true }
      ])
    }

    expect(
      structuredSessionSlashCommands('antigravity', [], undefined).some(
        (entry) => entry.name === 'new'
      )
    ).toBe(false)
    expect(
      structuredSessionSlashCommands('antigravity', undefined, undefined).some(
        (entry) => entry.name === 'new'
      )
    ).toBe(false)
    expect(
      structuredSessionSlashCommands('claude', ['clear', 'compact'], undefined).some(
        (entry) => entry.name === 'new'
      )
    ).toBe(false)

    const newSkill: DiscoveredSkill = {
      id: 'skill:new',
      name: 'new',
      description: 'Start a new chat',
      directoryPath: '/tmp/skills/new',
      skillFilePath: '/tmp/skills/new/SKILL.md',
      rootPath: '/tmp/skills',
      sourceKind: 'home',
      sourceLabel: '~/.agents/skills',
      providers: ['agent-skills'],
      installed: true,
      updatedAt: null
    }
    const commands = nativeChatPickerCommands(
      'antigravity',
      structuredSessionSlashCommands('antigravity', ['clear'], undefined),
      [newSkill]
    )
    const items = buildNativeChatPickerItems(commands, [newSkill], 'new', '/', undefined)
    expect(items.map((item) => ({ kind: item.kind, token: item.token }))).toEqual([
      { kind: 'command', token: '/new' },
      { kind: 'skill', token: '/new' }
    ])
  })
})

describe('agent-advertised /compact pass-through', () => {
  const advertisedCommands = [
    { name: 'clear', kind: 'command' as const, description: 'Clear context' },
    { name: 'compact', kind: 'command' as const, description: 'Compact conversation context' }
  ]

  it('sends an advertised /compact, with or without instructions, as prompt text', async () => {
    const { controller, ran } = makeController({
      agent: 'kiro',
      conversationCommands: ['clear'],
      sessionCommands: advertisedCommands
    })
    for (const text of ['/compact', '/compact retain API decisions']) {
      expect(
        isStructuredAgentSessionHostCommand(text, false, 'kiro', [], false, false, controller)
      ).toBe(false)
      expect(await dispatchStructuredAgentSessionComposerCommand(text, controller)).toEqual({
        handled: false,
        accepted: false,
        error: null
      })
    }
    expect(ran).toEqual([])
  })

  it('keeps /clear with the host even when the agent advertises it', async () => {
    const { controller, ran } = makeController({
      agent: 'kiro',
      conversationCommands: ['clear'],
      sessionCommands: advertisedCommands
    })
    expect(
      isStructuredAgentSessionHostCommand('/clear', false, 'kiro', [], false, false, controller)
    ).toBe(true)
    await dispatchStructuredAgentSessionComposerCommand('/clear', controller)
    expect(ran).toEqual([{ command: 'clear', instructions: undefined }])
  })

  it('does not pass through while the host has not reported its conversation commands', async () => {
    const { controller, ran } = makeController({
      agent: 'codex',
      conversationCommands: undefined,
      sessionCommands: advertisedCommands
    })
    expect(
      isStructuredAgentSessionHostCommand('/compact', false, 'codex', [], false, false, controller)
    ).toBe(true)
    expect(
      await dispatchStructuredAgentSessionComposerCommand('/compact', controller)
    ).toMatchObject({ handled: true, accepted: false, errorCode: 'commandUnsupportedByHost' })
    expect(ran).toEqual([])
  })

  it('runs /compact on the host when the host reports it', async () => {
    const { controller, ran } = makeController({
      agent: 'codex',
      conversationCommands: ['clear', 'compact'],
      sessionCommands: advertisedCommands
    })
    expect(
      isStructuredAgentSessionHostCommand('/compact', false, 'codex', [], false, false, controller)
    ).toBe(true)
    await dispatchStructuredAgentSessionComposerCommand('/compact', controller)
    expect(ran).toEqual([{ command: 'compact', instructions: undefined }])
  })

  it('still refuses /compact the agent did not advertise', async () => {
    const { controller, ran } = makeController({
      agent: 'kiro',
      conversationCommands: ['clear'],
      sessionCommands: [{ name: 'goal', kind: 'command', description: 'Set a goal' }]
    })
    expect(
      await dispatchStructuredAgentSessionComposerCommand('/compact', controller)
    ).toMatchObject({
      handled: true,
      accepted: false,
      errorCode: 'commandUnsupportedByHost',
      errorParams: { name: 'compact' }
    })
    expect(ran).toEqual([])
  })
})
