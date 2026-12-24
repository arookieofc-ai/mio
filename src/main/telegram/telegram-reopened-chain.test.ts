import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { BotSchema } from '../../shared/bot-types'
import { installLocalThreadMute } from '../local-connectors/admission'
import { TelegramRecentContext } from './telegram-recent-context'
import { TelegramRouter } from './telegram-router'
import { TelegramStateStore } from './telegram-state-store'

it('limits a reopened Telegram chain to messages missed in that chain', async () => {
  const bot = BotSchema.parse({
    id: 'bot-scout',
    name: 'Scout',
    hostId: 'local',
    folder: 'scout',
    folderWorkspaceId: 'ws-scout',
    agent: 'claude',
    avatar: null,
    paused: false,
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    telegramBots: [{ telegramBotId: '777001', botUsername: 'scout_bot' }],
    slack: null,
    linear: null,
    github: null,
    createdAt: 1,
    updatedAt: 1
  })
  const cred = {
    botId: bot.id,
    telegramBotId: '777001',
    botToken: 'test',
    botUsername: 'scout_bot',
    ownerUserId: '5001',
    updatedAt: '2026-01-01T00:00:00Z'
  }
  const dir = await mkdtemp(join(tmpdir(), 'mio-chain-'))
  const stateStore = new TelegramStateStore(join(dir, 'state.json'))
  const router = new TelegramRouter({
    getBot: () => bot,
    stateStore,
    recentContext: new TelegramRecentContext(),
    now: () => 1_000_000
  })
  const chat = { id: -123, type: 'group' as const }
  const from = { id: 5001, is_bot: false, first_name: 'Alex' }
  const post = (id: number, text: string, reply?: number) =>
    router.routeUpdate(cred, {
      update_id: id,
      message: {
        message_id: id,
        chat,
        from,
        date: 1000,
        text,
        ...(reply ? { reply_to_message: { message_id: reply, chat, from, date: 1000 } } : {})
      }
    })
  const muted = new Set<string>()
  installLocalThreadMute('telegram', {
    isMuted: (id) => muted.has(id),
    unmute: async (id) => {
      muted.delete(id)
    }
  })
  try {
    const first = await post(1, '@scout_bot first')
    if (first.kind !== 'message') {
      throw new Error(first.kind)
    }
    await post(2, 'handled', 1)
    await post(3, '@scout_bot other')
    muted.add(first.externalId)
    await post(4, 'missed', 1)
    await post(5, 'unrelated', 3)
    await post(6, 'another reply', 4)
    const result = await post(7, '@scout_bot return', 6)
    if (result.kind !== 'message') {
      throw new Error(result.kind)
    }
    expect(result.context).toMatchObject([
      { kind: 'earlier', text: 'missed' },
      { kind: 'earlier', text: 'another reply' }
    ])
    expect(muted.size).toBe(0)
  } finally {
    installLocalThreadMute('telegram', null)
    await stateStore.flush()
    await rm(dir, { recursive: true, force: true })
  }
})
