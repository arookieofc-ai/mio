import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostLabel } from '../use-bot-host-label'
import { useBotTelegramRead } from '@/lib/bot-telegram-state'
import { botTelegramCalls } from '@/lib/bot-connector-host-calls'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  BOT_MAX_MEMBERS,
  botMembersFrom,
  type BotTelegramLink
} from '../../../../../shared/bot-types'
import { normalizeTelegramUsername } from '../../../../../shared/connector-bot-telegram-contract'
import type { BotWhoCanAskService } from '../BotWhoCanAskList'
import { botTelegramErrorMessage } from './bot-telegram-copy'

/** A bot's Telegram row › People with access: the people on Telegram it lets ask.
 *  Admitting them saves them with the `telegram` source and this bot's numeric ID as workspace. */
export function useTelegramWhoCanAsk(
  hostId: ExecutionHostId,
  telegramBot: BotTelegramLink
): BotWhoCanAskService {
  const t = useTranslate()
  const hostName = useBotHostLabel(hostId)
  const { telegramBotId } = telegramBot
  const handle = `@${normalizeTelegramUsername(telegramBot.botUsername)}`
  const view = useBotTelegramRead(hostId)
  const owner =
    view.status === 'ready'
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
        botMembersFrom(members, 'telegram').filter(
          (member) => member.workspaceId === telegramBotId
        ),
      stamp: { source: 'telegram', workspaceId: telegramBotId },
      max: BOT_MAX_MEMBERS,
      search: async (query) => {
        const result = await botTelegramCalls(hostId).people({ telegramBotId, query })
        return result.ok
          ? {
              ok: true,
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
          : { ok: false, error: result.error }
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
      workspace: handle,
      outsiders: t(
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
    [hostId, hostName, telegramBotId, handle, ownerId, ownerName, t]
  )
}
