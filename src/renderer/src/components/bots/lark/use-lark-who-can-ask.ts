import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostLabel } from '../use-bot-host-label'
import { useBotLarkRead } from '@/lib/bot-lark-state'
import { botLarkCalls } from '@/lib/bot-connector-host-calls'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { BOT_MAX_MEMBERS, larkMembersOf, type BotLarkLink } from '../../../../../shared/bot-types'
import type { BotWhoCanAskService } from '../BotWhoCanAskList'
import { botLarkErrorMessage } from './bot-lark-copy'

/** A bot's Feishu/Lark row › People with access: the people in its Feishu/Lark tenant it lets ask.
 *  Admitting them saves them with the `lark` source and this app's App ID as their workspace. */
export function useLarkWhoCanAsk(hostId: ExecutionHostId, app: BotLarkLink): BotWhoCanAskService {
  const t = useTranslate()
  const hostName = useBotHostLabel(hostId)
  const { appId } = app
  const place = app.tenantName || app.botName || app.appId
  const view = useBotLarkRead(hostId)
  const owner =
    view.status === 'ready' ? view.lark.apps.find((entry) => entry.appId === appId) : undefined
  const ownerId = owner?.ownerOpenId ?? null
  const ownerName = owner ? owner.ownerName || owner.ownerOpenId || null : null
  return useMemo(
    (): BotWhoCanAskService => ({
      listed: (members) => larkMembersOf(members, appId),
      stamp: { source: 'lark', workspaceId: appId },
      max: BOT_MAX_MEMBERS,
      search: async (query) => {
        const result = await botLarkCalls(hostId).people({ appId, query })
        return result.ok
          ? {
              ok: true,
              value: {
                members: result.value.people.map((person) => ({
                  id: person.openId,
                  name: person.name,
                  ...(person.app ? { app: true as const } : {})
                })),
                complete: result.value.complete ?? true
              }
            }
          : { ok: false, error: result.error }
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
      workspace: place,
      outsiders: t(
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
    [hostId, hostName, appId, place, ownerId, ownerName, t]
  )
}
