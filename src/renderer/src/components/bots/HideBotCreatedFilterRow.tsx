import React from 'react'
import { Bot } from 'lucide-react'
import { FilterToggleRow } from '@/components/sidebar/worktree-list/controls/FilterToggleRow'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { selectBotsListed } from '@/components/sidebar/sidebar-section-visibility'
import { useAppStore } from '@/store'

/** Workspace options › Filters row for a bot's workspaces; only bots on this computer have them. */
export function HideBotCreatedFilterRow(): React.JSX.Element | null {
  const t = useTranslate()
  const hide = useAppStore((s) => s.hideBotCreatedWorkspaces)
  const setHide = useAppStore((s) => s.setHideBotCreatedWorkspaces)
  const botsListed = useAppStore(selectBotsListed)
  const hasBots = useBots(botsListed).length > 0
  if (!botsListed || (!hasBots && hide)) {
    return null
  }
  return (
    <FilterToggleRow
      icon={<Bot className="size-3.5" />}
      label={t('bots.workspaces.hideBotWorkspaces', 'Hide bot workspaces')}
      ariaLabel={t(
        'bots.workspaces.hideBotWorkspacesAria',
        "List a bot's workspaces, made or taken over, only under the bot, not in their project"
      )}
      checked={hide}
      onChange={setHide}
    />
  )
}
