import React, { useState } from 'react'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { refreshBotHost } from '@/lib/bot-catalog'
import { refreshBotTelegram, useBotTelegram } from '@/lib/bot-telegram-state'
import { botTelegramCalls } from '@/lib/bot-connector-host-calls'
import { openBotHostPageOrSay } from '@/lib/bot-host-page'
import { botTelegramHandle, type Bot, type BotTelegramLink } from '../../../../../shared/bot-types'
import { normalizeTelegramUsername } from '../../../../../shared/connector-bot-telegram-contract'
import { useConnectorSetup } from '../ConnectorSetupDialogs'
import { BotConnectorRow, type BotConnectorFix } from '../BotConnectorRow'
import type { BotConnectorTitle } from '../bot-connector-titles'
import { useBotHostLabel } from '../use-bot-host-label'
import { BotTelegramSetupDialog } from './BotTelegramSetupDialog'
import { telegramHowToAsk, botTelegramErrorMessage } from './bot-telegram-copy'
import { telegramCardFace, type TelegramCardFace } from './bot-telegram-card-face'
import { useTelegramWhoCanAsk } from './use-telegram-who-can-ask'

export { telegramCardFace }

/** One Telegram bot's row: how to ask it, its people with access, and its setup. */
export function BotTelegramCard({
  bot,
  telegramBot,
  title,
  defaultOpen
}: {
  bot: Bot
  /** The saved link for this bot; its live words come from the host's state. */
  telegramBot: BotTelegramLink
  title?: BotConnectorTitle
  defaultOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const view = useBotTelegram(bot.hostId)
  const confirm = useConfirmationDialog()
  const [setupOpen, setSetupOpen] = useState(false)
  const [reconnectOpen, setReconnectOpen] = useState(false)
  const addAccess = useConnectorSetup(bot)
  const [removing, setRemoving] = useState(false)
  const hostName = useBotHostLabel(bot.hostId)
  const face = telegramCardFace(view, telegramBot, hostName)
  const people = useTelegramWhoCanAsk(bot, telegramBot)
  const handle = botTelegramHandle(telegramBot)

  const remove = async (): Promise<void> => {
    const confirmed = await confirm({
      title: t('bots.telegram.connection.removeFromTitle', 'Remove {{name}} from Telegram?', {
        name: bot.name
      }),
      description: t(
        'bots.telegram.connection.removeNote',
        'Removing stops new work from Telegram. It does not delete the bot in Telegram.'
      ),
      confirmLabel: t('bots.telegram.connection.removeConfirm', 'Remove'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    setRemoving(true)
    const result = await botTelegramCalls(bot.hostId).disconnect({
      botId: bot.id,
      telegramBotId: telegramBot.telegramBotId
    })
    setRemoving(false)
    if (!result.ok) {
      toast.error(botTelegramErrorMessage(result.error, hostName))
    }
    await refreshBotHost(bot.hostId)
  }

  async function retryConnection(): Promise<void> {
    const result = await botTelegramCalls(bot.hostId).retry({
      telegramBotId: telegramBot.telegramBotId
    })
    if (!result.ok) {
      toast.error(botTelegramErrorMessage(result.error, hostName))
    }
    await refreshBotTelegram(bot.hostId)
  }

  const fixes: Record<NonNullable<TelegramCardFace['next']>, BotConnectorFix> = {
    retry: {
      label: t('bots.telegram.setup.retry', 'Try again'),
      onClick: () => void retryConnection()
    },
    finish: {
      label: t('bots.telegram.connection.finish', 'Finish setup'),
      onClick: () => setSetupOpen(true)
    }
  }

  return (
    <BotConnectorRow
      connector={{ id: 'telegram', Icon: Send }}
      name={title ?? handle}
      description={face.description}
      status={face.status}
      checking={view.status === 'loading'}
      fix={face.next ? fixes[face.next] : null}
      bot={bot}
      howToAsk={telegramHowToAsk(bot)}
      people={people}
      defaultOpen={defaultOpen}
      add={{
        label: t('bots.connectors.addAnotherBot', 'Add another bot'),
        onClick: () => addAccess.start('telegram')
      }}
      link={{
        label: t('bots.telegram.connection.openBot', 'Open {{handle}} in Telegram', {
          handle
        }),
        onClick: () =>
          void openBotHostPageOrSay(
            bot.hostId,
            `https://t.me/${encodeURIComponent(normalizeTelegramUsername(telegramBot.botUsername))}`,
            { bot, local: 'system' }
          )
      }}
      update={{
        label: t('bots.telegram.connection.reconnect', 'Reconnect…'),
        onClick: () => setReconnectOpen(true)
      }}
      remove={{
        label: t('bots.connector.removeFrom', 'Remove from {{place}}…', {
          place: 'Telegram'
        }),
        onSelect: () => void remove(),
        disabled: removing
      }}
    >
      <BotTelegramSetupDialog bot={bot} open={setupOpen} onOpenChange={setSetupOpen} />
      <BotTelegramSetupDialog
        bot={bot}
        telegramBotId={telegramBot.telegramBotId}
        open={reconnectOpen}
        onOpenChange={setReconnectOpen}
      />
      {addAccess.dialogs}
    </BotConnectorRow>
  )
}
