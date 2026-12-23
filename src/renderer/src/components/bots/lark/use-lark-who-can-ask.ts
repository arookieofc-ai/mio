import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostLabel } from '../use-bot-host-label'
import { useBotLarkRead } from '@/lib/bot-lark-state'
import { botLarkCalls } from '@/lib/bot-connector-host-calls'
import {
  BOT_MAX_MEMBERS,
  botLarkApps,
  botMembersFrom,
  larkMembersOf,
  type Bot,
  type BotLarkLink
} from '../../../../../shared/bot-types'
import { BOT_LARK_OFF } from '../../../../../shared/connector-bot-lark-contract'
import type { BotWhoCanAskService } from '../BotWhoCanAskList'
import { botLarkErrorMessage } from './bot-lark-copy'

/**
 * A bot's Feishu/Lark row › People with access: the people in its Feishu/Lark tenant it lets ask.
 * Admitting them saves them with the `lark` source and this app's App ID as their workspace.
 * No app: every Feishu/Lark person no remaining app row lists, for a row left after its app
 * was removed; adding stays off until an app is connected again.
 */
export function useLarkWhoCanAsk(bot: Bot, app?: BotLarkLink): BotWhoCanAskService {
  const t = useTranslate()
  const hostName = useBotHostLabel(bot.hostId)
  const appId = app?.appId ?? null
  const liveAppIds = useMemo(() => new Set(botLarkApps(bot).map((linked) => linked.appId)), [bot])
  const place = app ? app.tenantName || app.botName || app.appId : 'Feishu/Lark'
  const view = useBotLarkRead(bot.hostId)
  const owner =
    view.status === 'ready' && appId !== null
      ? view.lark.apps.find((entry) => entry.appId === appId)
      : undefined
  const ownerId = owner?.ownerOpenId ?? null
  const ownerName = owner ? owner.ownerName || owner.ownerOpenId || null : null
  return useMemo(
    (): BotWhoCanAskService => ({
      listed: (members) =>
        appId === null
          ? botMembersFrom(members, 'lark').filter(
              (member) => !liveAppIds.has(member.workspaceId ?? '')
            )
          : larkMembersOf(members, appId),
      stamp: appId === null ? { source: 'lark' } : { source: 'lark', workspaceId: appId },
      max: BOT_MAX_MEMBERS,
      // No app: Add is off (outsiders is null), so this search never runs.
      search:
        appId === null
          ? () => Promise.resolve({ ok: false as const, error: BOT_LARK_OFF })
          : async (query) => {
              const result = await botLarkCalls(bot.hostId).people({ appId, query })
              return result.ok
                ? {
                    ok: true as const,
                    value: {
                      members: result.value.people.map((person) => ({
                        id: person.openId,
                        name: person.name,
                        ...(person.app ? { app: true as const } : {})
                      })),
                      complete: result.value.complete ?? true
                    }
                  }
                : { ok: false as const, error: result.error }
            },
      errorMessage: (code) => botLarkErrorMessage(code, hostName),
      searchPlaceholder: t('bots.whoCanAsk.searchIn', 'Search people in {{workspace}}', {
        workspace: place
      }),
      peopleHeading: t('bots.whoCanAsk.peopleIn', 'People in {{workspace}}', {
        workspace: place
      }),
      noMatch: (query) => ({
        title: t('bots.whoCanAsk.noOneNamed', 'No one named “{{query}}” in {{workspace}}', {
          query,
          workspace: place
        }),
        detail: t(
          'bots.lark.whoCanAsk.noMatchDetail',
          'People in your Feishu/Lark tenant can be added. Anyone else gets a public reply to ask you.'
        )
      }),
      ownerId,
      ownerName,
      kind: 'lark',
      connector: 'Feishu/Lark',
      workspace: app === undefined ? null : place,
      outsiders:
        app === undefined
          ? null
          : t(
              'bots.lark.whoCanAsk.outsiders',
              'Everyone else in {{workspace}} gets a public reply to ask you.',
              { workspace: place }
            ),
      notYet: t(
        'bots.lark.whoCanAsk.needsSetup',
        'Finish setup to connect this Feishu/Lark app, then pick people here.'
      ),
      accessRequests: null
    }),
    [bot.hostId, hostName, appId, app, place, liveAppIds, ownerId, ownerName, t]
  )
}
