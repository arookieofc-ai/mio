import React from 'react'
import { ChevronDown } from 'lucide-react'

import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { LinearIssueEditController } from './linear-item-drawer-edit-controller'
import { makeLinearIssueEditPopovers } from './linear-item-drawer-edit-popovers'

export function renderLinearIssuePropertiesLayout(
  controller: LinearIssueEditController,
  t: Translate = translate
): React.JSX.Element {
  const popovers = makeLinearIssueEditPopovers(controller, t, 'properties')

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-border/60 bg-card text-card-foreground shadow-xs">
        <div className="flex h-10 items-center gap-1 border-b border-border/50 px-4 text-sm font-medium text-muted-foreground">
          <span>{t('auto.components.LinearItemDrawer.dd304de85a', 'Properties')}</span>
          <ChevronDown className="size-3.5" />
        </div>
        <div className="space-y-1 p-3">
          {popovers.state()}

          {popovers.priority()}

          {popovers.assignee()}

          {popovers.estimate()}
        </div>
      </section>

      <section className="rounded-xl border border-border/60 bg-card text-card-foreground shadow-xs">
        <div className="flex h-10 items-center gap-1 border-b border-border/50 px-4 text-sm font-medium text-muted-foreground">
          <span>{t('auto.components.LinearItemDrawer.64bfffc4dd', 'Labels')}</span>
          <ChevronDown className="size-3.5" />
        </div>
        <div className="p-3">{popovers.labels()}</div>
      </section>
    </div>
  )
}
