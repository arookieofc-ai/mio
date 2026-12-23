import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostLabel } from '../use-bot-host-label'
import { useBotTelegramRead } from '@/lib/bot-telegram-state'
import { botTelegramCalls } from '@/lib/bot-connector-host-calls'
import {
  BOT_MAX_MEMBERS,
  botMembersFrom,
  botTelegramBots,
  type Bot,
  type BotTelegramLink
} from '../../../../../shared/bot-types'
import {
  BOT_TELEGRAM_OFF,
  normalizeTelegramUsername
} from '../../../../../shared/connector-bot-telegram-contract'
import type { BotWhoCanAskService } from '../BotWhoCanAskList'
import { botTelegramErrorMessage } from './bot-telegram-copy'

/**
 * A bot's Telegram row › People with access: the people on Telegram it lets ask.
 * Admitting them saves them with the `telegram` source and this bot's numeric ID as workspace.
 * No bot: every Telegram person no remaining bot row lists, for a row left after its bot was
 * removed; adding stays off until a bot is connected again.
 */
export function useTelegramWhoCanAsk(bot: Bot, telegramBot?: BotTelegramLink): BotWhoCanAskService {
  const t = useTranslate()
  const hostName = useBotHostLabel(bot.hostId)
  const telegramBotId = telegramBot?.telegramBotId ?? null
  const liveBotIds = useMemo(
    () => new Set(botTelegramBots(bot).map((linked) => linked.telegramBotId)),
    [bot]
  )
  const handle = telegramBot ? `@${normalizeTelegramUsername(telegramBot.botUsername)}` : 'Telegram'
  const view = useBotTelegramRead(bot.hostId)
  const owner =
    view.status === 'ready' && telegramBotId !== null
      ? view.telegram.bots.find((entry) => entry.telegramBotId === telegramBotId)
      : undefined
  const ownerId = owner?.ownerTelegramUserId ?? null
  const ownerName = owner
    ? owner.ownerName ||
      (owner.ownerUsername ? `@${normalizeTelegramUsername(owner.ownerUsername)}` : null) ||
      owner.ownerTelegramUserId ||
      null
    : null
  return useMemo(
    (): BotWhoCanAskService => ({
      listed: (members) =>
        telegramBotId === null
          ? botMembersFrom(members, 'telegram').filter(
              (member) => !liveBotIds.has(member.workspaceId ?? '')
            )
          : botMembersFrom(members, 'telegram').filter(
              (member) => member.workspaceId === telegramBotId
            ),
      stamp:
        telegramBotId === null
          ? { source: 'telegram' }
          : { source: 'telegram', workspaceId: telegramBotId },
      max: BOT_MAX_MEMBERS,
      // No bot: Add is off (outsiders is null), so this search never runs.
      search:
        telegramBotId === null
          ? () => Promise.resolve({ ok: false as const, error: BOT_TELEGRAM_OFF })
          : async (query) => {
              const result = await botTelegramCalls(bot.hostId).people({
                telegramBotId,
                query
              })
              return result.ok
                ? {
                    ok: true as const,
                    value: {
                      members: result.value.people.map((person) => ({
                        id: person.userId,
                        name: person.name,
                        ...(person.username
                          ? { handle: `@${normalizeTelegramUsername(person.username)}` }
                          : {})
                      })),
                      complete: true
                    }
                  }
                : { ok: false as const, error: result.error }
            },
      errorMessage: (code) => botTelegramErrorMessage(code, hostName),
      searchPlaceholder: t('bots.whoCanAsk.searchIn', 'Search people in {{workspace}}', {
        workspace: handle
      }),
      peopleHeading: t('bots.whoCanAsk.peopleIn', 'People in {{workspace}}', {
        workspace: handle
      }),
      noMatch: (query) => ({
        title: t('bots.whoCanAsk.noOneNamed', 'No one named “{{query}}” in {{workspace}}', {
          query,
          workspace: handle
        }),
        detail: t(
          'bots.telegram.whoCanAsk.noMatchDetail',
          'People who have talked to {{handle}} can be added. Anyone else gets a public reply to ask you.',
          { handle }
        )
      }),
      ownerId,
      ownerName,
      kind: 'telegram',
      connector: 'Telegram',
      workspace: telegramBot === undefined ? null : handle,
      outsiders:
        telegramBot === undefined
          ? null
          : t(
              'bots.telegram.whoCanAsk.outsiders',
              'Everyone else who messages {{handle}} gets a public reply to ask you.',
              { handle }
            ),
      notYet: t(
        'bots.telegram.whoCanAsk.needsSetup',
        'Finish setup to connect this Telegram bot, then pick people here.'
      ),
      accessRequests: null
    }),
    [bot.hostId, hostName, telegramBotId, telegramBot, handle, liveBotIds, ownerId, ownerName, t]
  )
}
