import React from 'react'

import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { LinearIssueEditController } from './linear-item-drawer-edit-controller'
import { makeLinearIssueEditPopovers } from './linear-item-drawer-edit-popovers'

export function renderLinearIssueChipsLayout(
  controller: LinearIssueEditController,
  t: Translate = translate
): React.JSX.Element {
  const popovers = makeLinearIssueEditPopovers(controller, t, 'chips')

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5">
      {popovers.state()}

      {popovers.priority()}

      {popovers.estimate()}

      {popovers.assignee()}

      {popovers.labels()}
    </div>
  )
}
