import React, { useState } from 'react'
import { Feather } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { refreshBotHost } from '@/lib/bot-catalog'
import { refreshBotLark, useBotLark } from '@/lib/bot-lark-state'
import { botLarkCalls } from '@/lib/bot-connector-host-calls'
import { openBotHostPageOrSay } from '@/lib/bot-host-page'
import { larkEndpoints } from '../../../../../shared/connector-bot-lark-contract'
import { botLarkServiceName, type Bot, type BotLarkLink } from '../../../../../shared/bot-types'
import { useConnectorSetup } from '../ConnectorSetupDialogs'
import { BotConnectorRow, type BotConnectorFix } from '../BotConnectorRow'
import type { BotConnectorTitle } from '../bot-connector-titles'
import { useBotHostLabel } from '../use-bot-host-label'
import { BotLarkSetupDialog } from './BotLarkSetupDialog'
import { larkHowToAsk, botLarkErrorMessage } from './bot-lark-copy'
import { larkCardFace, type LarkCardFace } from './bot-lark-card-face'
import { useLarkWhoCanAsk } from './use-lark-who-can-ask'

export { larkCardFace }

/** One Feishu/Lark app's row: how to ask, its people with access, and its setup. */
export function BotLarkCard({
  bot,
  app,
  title,
  defaultOpen
}: {
  bot: Bot
  /** The saved link for this app; its live words come from the host's state. */
  app: BotLarkLink
  title?: BotConnectorTitle
  defaultOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const view = useBotLark(bot.hostId)
  const confirm = useConfirmationDialog()
  const [setupOpen, setSetupOpen] = useState(false)
  const [reconnectOpen, setReconnectOpen] = useState(false)
  const addAccess = useConnectorSetup(bot)
  const [removing, setRemoving] = useState(false)
  const hostName = useBotHostLabel(bot.hostId)
  const face = larkCardFace(view, app, hostName)
  const people = useLarkWhoCanAsk(bot, app)
  const service = botLarkServiceName(app)

  const remove = async (): Promise<void> => {
    const confirmed = await confirm({
      title: t('bots.lark.connection.removeFromTitle', 'Remove {{name}} from Feishu/Lark?', {
        name: bot.name
      }),
      description: t(
        'bots.lark.connection.removeNote',
        'Removing stops new work from Feishu/Lark. It does not delete the app in Feishu/Lark.'
      ),
      confirmLabel: t('bots.lark.connection.removeConfirm', 'Remove'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    setRemoving(true)
    const result = await botLarkCalls(bot.hostId).disconnect({ botId: bot.id, appId: app.appId })
    setRemoving(false)
    if (!result.ok) {
      toast.error(botLarkErrorMessage(result.error, hostName))
    }
    await refreshBotHost(bot.hostId)
  }

  async function checkApproval(): Promise<void> {
    const result = await botLarkCalls(bot.hostId).checkApproval({ appId: app.appId })
    if (!result.ok) {
      toast.error(botLarkErrorMessage(result.error, hostName))
      return
    }
    await refreshBotHost(bot.hostId)
    if (result.value.status === 'connected') {
      toast.success(t('bots.lark.connection.approved', 'Approved'))
    }
  }

  const fixes: Record<NonNullable<LarkCardFace['next']>, BotConnectorFix> = {
    retry: {
      label: t('bots.lark.setup.retry', 'Try again'),
      onClick: () => void refreshBotLark(bot.hostId)
    },
    finish: {
      label: t('bots.lark.connection.finish', 'Finish setup'),
      onClick: () => setSetupOpen(true)
    },
    check: {
      label: t('bots.lark.connection.checkApproval', 'Check approval'),
      onClick: () => void checkApproval()
    }
  }

  return (
    <BotConnectorRow
      connector={{ id: 'lark', Icon: Feather }}
      name={title ?? service}
      description={face.description}
      status={face.status}
      checking={view.status === 'loading'}
      fix={face.next ? fixes[face.next] : null}
      bot={bot}
      howToAsk={larkHowToAsk(bot)}
      people={people}
      defaultOpen={defaultOpen}
      add={{
        label: t('bots.connectors.addAnotherApp', 'Add another app'),
        onClick: () => addAccess.start('lark')
      }}
      link={{
        label: t('bots.lark.connection.openConsole', 'Open the Developer Console'),
        onClick: () =>
          void openBotHostPageOrSay(bot.hostId, larkEndpoints(app.region).consoleUrl, {
            bot,
            local: 'system'
          })
      }}
      update={{
        label: t('bots.lark.connection.reconnect', 'Reconnect…'),
        onClick: () => setReconnectOpen(true)
      }}
      remove={{
        label: t('bots.connector.removeFrom', 'Remove from {{place}}…', {
          place: service
        }),
        onSelect: () => void remove(),
        disabled: removing
      }}
    >
      <BotLarkSetupDialog bot={bot} open={setupOpen} onOpenChange={setSetupOpen} />
      <BotLarkSetupDialog
        bot={bot}
        appId={app.appId}
        open={reconnectOpen}
        onOpenChange={setReconnectOpen}
      />
      {addAccess.dialogs}
    </BotConnectorRow>
  )
}
