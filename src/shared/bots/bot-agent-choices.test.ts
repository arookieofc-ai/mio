import { describe, expect, it } from 'vitest'
import {
  buildNewTabAgentMenuRows,
  type NewTabAgentMenuRow
} from '../agent-launch/picker/agent-launch-picker-rows'
import {
  botAgentChoices,
  botNewChatAgents,
  hostNewChatAgents,
  newBotAgent,
  readyBotDefaultAgent,
  type BotAgentMenuModel
} from './bot-agent-choices'

const settled = (
  rows: NewTabAgentMenuRow[],
  detectedIds: string[] | null = rows.map((row) => row.agent)
): Extract<BotAgentMenuModel, { state: 'settled' }> => ({
  state: 'settled',
  rows,
  detection: { detectedIds }
})

describe('botNewChatAgents', () => {
  it('lists nothing while the menu is still learning the host', () => {
    expect(botNewChatAgents({ agent: 'claude' }, { state: 'loading' })).toEqual([])
  })

  it('lists the agents that start here as the + menu does, the bot’s own first', () => {
    const model = settled(
      [
        { kind: 'chat', agent: 'claude' },
        { kind: 'cli', agent: 'droid', chat: true },
        { kind: 'chat-unavailable', agent: 'cursor', reason: 'not-on-host' },
        // Offers to install the agent first: not one the user has.
        { kind: 'chat', agent: 'grok', setup: true },
        { kind: 'chat', agent: 'kimi', setup: true }
      ],
      ['claude', 'droid', 'cursor']
    )
    expect(botNewChatAgents({ agent: 'droid' }, model)).toEqual([
      { agent: 'droid' },
      { agent: 'claude' }
    ])
    expect(botNewChatAgents({ agent: 'droid' }, model, true)).toEqual([
      { agent: 'droid' },
      { agent: 'claude' },
      { agent: 'cursor', unavailable: 'not-on-host' }
    ])
  })

  it('lists every agent when none starts a side chat, and never offers one that can’t', () => {
    const noneStarts = settled([
      { kind: 'chat-unavailable', agent: 'copilot', reason: 'too-old' },
      { kind: 'cli', agent: 'copilot' },
      { kind: 'chat-unavailable', agent: 'claude', reason: 'windows' },
      { kind: 'cli', agent: 'claude' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, noneStarts)).toEqual([
      { agent: 'claude', unavailable: 'windows' },
      { agent: 'copilot', unavailable: 'too-old' }
    ])
    expect(botNewChatAgents({ agent: 'pi' }, settled([{ kind: 'cli', agent: 'pi' }]))).toEqual([
      { agent: 'pi', unavailable: 'not-on-host' }
    ])
    const installFirst = settled([{ kind: 'chat', agent: 'claude', setup: true }], [])
    expect(botNewChatAgents({ agent: 'claude' }, installFirst, true)).toEqual([
      { agent: 'claude', unavailable: 'not-installed' }
    ])
  })

  it('keeps a CLI too old for chat listed, disabled, and never an agent with no chat', () => {
    const model = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'chat-unavailable', agent: 'copilot', reason: 'too-old' },
      { kind: 'cli', agent: 'copilot' },
      { kind: 'chat-unavailable', agent: 'cursor', reason: 'not-on-host' },
      { kind: 'cli', agent: 'cursor' },
      { kind: 'cli', agent: 'pi' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, model)).toEqual([
      { agent: 'claude' },
      { agent: 'copilot', unavailable: 'too-old' }
    ])
    expect(hostNewChatAgents(model)).toEqual([
      { agent: 'claude' },
      { agent: 'cursor', unavailable: 'not-on-host' },
      { agent: 'copilot', unavailable: 'too-old' }
    ])
  })

  it('leaves out agents disabled in Agent settings', () => {
    const rows = buildNewTabAgentMenuRows({
      settings: { disabledTuiAgents: ['codex'] },
      detectedOnHost: ['claude', 'codex'],
      chatAgents: ['claude', 'codex'],
      hostChatAnswer: () => 'yes',
      chatProgram: () => 'available'
    })
    const agents = botNewChatAgents({ agent: 'claude' }, settled(rows, ['claude', 'codex'])).map(
      (entry) => entry.agent
    )
    expect(agents).toContain('claude')
    expect(agents).not.toContain('codex')
  })

  it('falls back to the bot’s own agent when none is enabled', () => {
    const setupOnly = settled([{ kind: 'chat', agent: 'grok', setup: true }], [])
    expect(botNewChatAgents({ agent: 'claude' }, setupOnly)).toEqual([
      { agent: 'claude', unavailable: 'not-installed' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, settled([], null))).toEqual([
      { agent: 'claude', unavailable: 'check-failed' }
    ])
  })
})

describe('botAgentChoices', () => {
  it('never offers an agent the host lacks as the first choice when installed agents are required', () => {
    // A WSL distro without Linux agents: only chats that would install one first.
    const setupOnly = settled(
      [
        { kind: 'chat', agent: 'grok', setup: true },
        { kind: 'chat', agent: 'claude', setup: true }
      ],
      []
    )
    expect(botAgentChoices(setupOnly, undefined, true)).toEqual([])
    const mixed = settled([
      { kind: 'chat', agent: 'claude', setup: true },
      { kind: 'cli', agent: 'codex', chat: true }
    ])
    expect(botAgentChoices(mixed, undefined, true)).toEqual(['codex'])
  })
})

describe('readyBotDefaultAgent', () => {
  it('keeps a ready default, not one whose chat installs it first', () => {
    const model = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'chat', agent: 'codex', setup: true }
    ])
    const choices = botAgentChoices(model)
    expect(newBotAgent(choices, readyBotDefaultAgent(model, 'codex'))).toBe('claude')
    expect(newBotAgent(choices, readyBotDefaultAgent(model, 'claude'))).toBe('claude')
    const ready = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'cli', agent: 'codex', chat: true }
    ])
    expect(newBotAgent(botAgentChoices(ready), readyBotDefaultAgent(ready, 'codex'))).toBe('codex')
    // Antigravity is listed before Grok, but a new bot without a ready default still gets Grok.
    expect(newBotAgent(['antigravity', 'grok'], undefined)).toBe('grok')
  })
})
