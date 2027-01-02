import type { Translate } from '@/i18n/use-translate'
import { botMembersFrom, type BotMember } from '../../../../shared/bot-types'
import type { BotWhoCanAskService } from './BotWhoCanAskList'

/** Shared picker headings and empty-search copy for workspace-scoped bot connectors. */
export function workspaceWhoCanAskCopy(
  t: Translate,
  workspace: string,
  noMatchDetail: string
): Pick<BotWhoCanAskService, 'searchPlaceholder' | 'peopleHeading' | 'noMatch'> {
  return {
    searchPlaceholder: t('bots.whoCanAsk.searchIn', 'Search people in {{workspace}}', {
      workspace
    }),
    peopleHeading: t('bots.whoCanAsk.peopleIn', 'People in {{workspace}}', { workspace }),
    noMatch: (query) => ({
      title: t('bots.whoCanAsk.noOneNamed', 'No one named “{{query}}” in {{workspace}}', {
        query,
        workspace
      }),
      detail: noMatchDetail
    })
  }
}

/** Members from a connector whose linked app/bot row was removed. */
export function orphanedConnectorMembers(
  members: readonly BotMember[],
  source: Parameters<typeof botMembersFrom>[1],
  liveWorkspaceIds: ReadonlySet<string>
): BotMember[] {
  return botMembersFrom(members, source).filter(
    (member) => !liveWorkspaceIds.has(member.workspaceId ?? '')
  )
}
