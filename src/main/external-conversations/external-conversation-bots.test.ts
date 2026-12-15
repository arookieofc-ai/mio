import { describe, expect, it } from 'vitest'
import type { ExternalConversationLink } from '../../shared/connectors/external-conversation-link'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { chatPaneKey } from './external-conversation-chat'
import { botChatFor, type ConversationBots } from './external-conversation-bots'
import { findLink, type ExternalConversationLinkStore } from './external-conversation-links'
import { writeChatLink } from './external-conversation-link-writes'
import type { ConversationKey } from './external-conversation-types'

const FOLDER_A = 'folder-bot-alpha'
const FOLDER_B = 'folder-bot-beta'
const WORKTREE_A = folderWorkspaceKey(FOLDER_A)
const WORKTREE_B = folderWorkspaceKey(FOLDER_B)
const KEY: ConversationKey = { source: 'slack', externalId: 'T1:C1:1.0' }
const LEGACY_KEY: ConversationKey = { source: 'slack', externalId: 'T1:C2:2.0' }

function linkFor(
  key: ConversationKey,
  sessionId: string,
  botId?: string
): ExternalConversationLink {
  return {
    ...key,
    sessionId,
    agent: 'claude',
    paneKey: chatPaneKey(sessionId),
    ...(botId ? { bot: { kind: 'bot' as const, botId } } : {}),
    createdAt: 1_700_000_000_000
  }
}

type FolderRecord = { id: string; externalConversations?: ExternalConversationLink[] }

function makeStore(initial: Record<string, ExternalConversationLink[]>) {
  const folders = new Map<string, FolderRecord>(
    Object.entries(initial).map(([id, externalConversations]) => [
      id,
      { id, externalConversations }
    ])
  )
  const store: ExternalConversationLinkStore = {
    getWorktreeMeta: () => undefined,
    setWorktreeMeta: () => {},
    getRepos: () => [],
    getAllWorktreeMeta: () => ({}),
    getFolderWorkspaces: () => [...folders.values()],
    getFolderWorkspace: (id) => folders.get(id),
    updateFolderWorkspace: (id, patch) => {
      const current = folders.get(id)
      if (current) {
        folders.set(id, { ...current, ...patch })
      }
    }
  }
  return { store, folders }
}

function makeBots(): ConversationBots {
  return {
    refusal: () => null,
    open: async (target) => ({
      worktreeId: target.botId === 'bot-beta' ? WORKTREE_B : WORKTREE_A,
      sessionId: `session-of-${target.botId}`,
      agent: 'claude'
    }),
    workLinks: async () => []
  }
}

describe('botChatFor connector ownership across bots', () => {
  it('opens a fresh chat for the new bot when the connector moved, and drops the stale link', async () => {
    const { store, folders } = makeStore({
      [FOLDER_A]: [linkFor(KEY, 'session-alpha', 'bot-alpha')],
      [FOLDER_B]: []
    })
    const bots = makeBots()

    const chat = await botChatFor(store, bots, KEY, { kind: 'bot', botId: 'bot-beta' })
    if (!('worktreeId' in chat)) {
      throw new Error('expected a chat, not a delivery outcome')
    }
    expect(chat).toMatchObject({
      worktreeId: WORKTREE_B,
      sessionId: 'session-of-bot-beta',
      bot: { kind: 'bot', botId: 'bot-beta' }
    })

    writeChatLink(store, KEY, chat, 'moved here')
    expect(folders.get(FOLDER_A)?.externalConversations).toEqual([])
    const linked = findLink(store, KEY)
    expect(linked?.workspace.worktreeId).toBe(WORKTREE_B)
    expect(linked?.link.bot).toEqual({ kind: 'bot', botId: 'bot-beta' })
  })

  it('retains the old binding if the target workspace is gone', async () => {
    const { store } = makeStore({ [FOLDER_A]: [linkFor(KEY, 'session-alpha', 'bot-alpha')] })
    const chat = await botChatFor(store, makeBots(), KEY, { kind: 'bot', botId: 'bot-beta' })
    if (!('worktreeId' in chat)) {
      throw new Error('expected a chat')
    }
    expect(() => writeChatLink(store, KEY, chat)).toThrow('external_conversation_link_unwritten')
    expect(findLink(store, KEY)?.link.sessionId).toBe('session-alpha')
  })

  it('keeps same-bot and legacy ownerless links on their chats instead of reopening', async () => {
    const { store } = makeStore({
      [FOLDER_A]: [
        linkFor(KEY, 'session-alpha', 'bot-alpha'),
        linkFor(LEGACY_KEY, 'session-legacy')
      ]
    })
    const bots = makeBots()

    const sameBot = await botChatFor(store, bots, KEY, { kind: 'bot', botId: 'bot-alpha' })
    expect(sameBot).toMatchObject({ sessionId: 'session-alpha' })
    const legacy = await botChatFor(store, bots, LEGACY_KEY, { kind: 'bot', botId: 'bot-alpha' })
    expect(legacy).toMatchObject({ sessionId: 'session-legacy' })
  })
})
