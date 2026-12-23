// @protected-copy: drawn inside the security-surface setup dialog
import React, { useEffect, useRef, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { botTelegramCalls } from '@/lib/bot-connector-host-calls'
import { refreshBotHost } from '@/lib/bot-catalog'
import {
  isValidTelegramBotToken,
  type ConnectorTelegramBotStatus
} from '../../../../../shared/connector-bot-telegram-contract'
import type { Bot } from '../../../../../shared/bot-types'
import { ConnectorSetupHeader, connectorSetupFor } from '../connector-connect-parts'
import { useBotHostLabel } from '../use-bot-host-label'
import { botTelegramErrorMessage } from './bot-telegram-copy'
import { TelegramSetupSteps, type TelegramSetupStep } from './bot-telegram-setup-steps'

const TELEGRAM = { id: 'telegram', Icon: Send } as const
const PAIRING_POLL_MS = 3000

type Step = TelegramSetupStep

/** Add a Telegram bot to a bot: paste a bot token from @BotFather, or pair one in one tap. */
export function BotTelegramSetupDialog({
  bot,
  telegramBotId: reconnectTelegramBotId,
  open,
  onOpenChange
}: {
  bot: Bot
  /** Set when reconnecting a Telegram bot of this bot: its link replaces this one. */
  telegramBotId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const hostName = useBotHostLabel(bot.hostId)
  const calls = botTelegramCalls(bot.hostId)
  const [step, setStep] = useState<Step>({ kind: 'choose' })
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [privacy, setPrivacy] = useState<string | null>(null)
  const pairingRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopPolling = (): void => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  const cancelPairing = (): void => {
    stopPolling()
    const pairingId = pairingRef.current
    pairingRef.current = null
    if (pairingId) {
      void calls.cancelPairing({ pairingId })
    }
  }
  const close = (next: boolean): void => {
    if (!next) {
      cancelPairing()
      setStep({ kind: 'choose' })
      setError(null)
      setToken('')
      setPrivacy(null)
    }
    onOpenChange(next)
  }

  const pollPairing = async (pairingId: string): Promise<void> => {
    const result = await calls.pollPairing({ pairingId })
    if (pairingRef.current !== pairingId) {
      return
    }
    if (!result.ok) {
      setStep({ kind: 'failed', message: botTelegramErrorMessage(result.error, hostName) })
      pairingRef.current = null
      return
    }
    const value = result.value
    if (value.status === 'pending') {
      timerRef.current = setTimeout(() => void pollPairing(pairingId), PAIRING_POLL_MS)
      return
    }
    pairingRef.current = null
    if (value.status === 'expired') {
      setStep({
        kind: 'failed',
        message: t('bots.telegram.setup.pairingExpired', 'Pairing expired. Start again.')
      })
      return
    }
    if (value.status === 'error') {
      setStep({ kind: 'failed', message: botTelegramErrorMessage(value.error, hostName) })
      return
    }
    if (value.status === 'webhook_conflict') {
      setStep({ kind: 'webhook', pairingId })
      return
    }
    await refreshBotHost(bot.hostId)
    setStep({ kind: 'done', bot: value.bot })
  }

  const startPairing = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const result = await calls.startPairing({
      botId: bot.id,
      ...(reconnectTelegramBotId ? { replaceTelegramBotId: reconnectTelegramBotId } : {})
    })
    setBusy(false)
    if (!result.ok) {
      setError(botTelegramErrorMessage(result.error, hostName))
      return
    }
    pairingRef.current = result.value.pairingId
    setStep({
      kind: 'pairing',
      pairingId: result.value.pairingId,
      suggestedUsername: result.value.suggestedUsername,
      deepLink: result.value.deepLink
    })
    timerRef.current = setTimeout(() => void pollPairing(result.value.pairingId), PAIRING_POLL_MS)
  }

  const clearWebhookAndConnect = async (): Promise<void> => {
    if (step.kind !== 'webhook') {
      return
    }
    setBusy(true)
    const result = await calls.clearWebhookAndConnect({ pairingId: step.pairingId })
    setBusy(false)
    if (!result.ok) {
      toast.error(botTelegramErrorMessage(result.error, hostName))
      return
    }
    if (result.value.status === 'auth_error') {
      toast.error(botTelegramErrorMessage(result.value.error, hostName))
      return
    }
    if (result.value.status === 'webhook_conflict') {
      toast.error(botTelegramErrorMessage('conflict', hostName))
      return
    }
    await refreshBotHost(bot.hostId)
    setStep({ kind: 'done', bot: result.value.bot })
  }

  const submitToken = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmed = token.trim()
    if (!trimmed || busy) {
      return
    }
    if (!isValidTelegramBotToken(trimmed)) {
      setError(
        t(
          'bots.telegram.setup.tokenInvalid',
          'That does not look like a Telegram bot token. Copy it from @BotFather.'
        )
      )
      return
    }
    setBusy(true)
    setError(null)
    const result = await calls.connectToken({
      botId: bot.id,
      token: trimmed,
      ...(reconnectTelegramBotId ? { replaceTelegramBotId: reconnectTelegramBotId } : {})
    })
    setBusy(false)
    setToken('')
    if (!result.ok) {
      setError(botTelegramErrorMessage(result.error, hostName))
      return
    }
    await refreshBotHost(bot.hostId)
    if (result.value.status === 'pending') {
      setStep({
        kind: 'claim',
        telegramBotId: result.value.bot.telegramBotId,
        bot: result.value.bot,
        code: result.value.code
      })
    } else {
      setStep({ kind: 'done', bot: result.value.bot })
    }
  }

  const checkClaim = async (telegramBotId: string): Promise<void> => {
    setBusy(true)
    const result = await calls.claimState({ telegramBotId })
    setBusy(false)
    if (!result.ok) {
      toast.error(botTelegramErrorMessage(result.error, hostName))
      return
    }
    if (result.value.status === 'pending') {
      toast.info(t('bots.telegram.setup.claimWaiting', 'No owner has sent the code yet.'))
      return
    }
    finishWithPrivacy(result.value.bot)
  }

  const finishWithPrivacy = (connected: ConnectorTelegramBotStatus): void => {
    void (async () => {
      const result = await calls.checkPrivacy({ telegramBotId: connected.telegramBotId })
      if (result.ok && result.value.status === 'ok' && !result.value.canReadAllGroupMessages) {
        setPrivacy(
          t(
            'bots.telegram.setup.privacyHint',
            'In @BotFather, turn off Privacy mode for this bot so it can read group messages.'
          )
        )
      }
    })()
    setStep({ kind: 'done', bot: connected })
  }

  useEffect(() => {
    return () => {
      stopPolling()
    }
  }, [])

  const title =
    step.kind === 'done'
      ? t('bots.telegram.setup.isIn', '{{name}} is in Telegram', { name: bot.name })
      : reconnectTelegramBotId
        ? t('bots.telegram.setup.reconnectTitle', 'Reconnect {{name}} in Telegram', {
            name: bot.name
          })
        : t('bots.telegram.setup.title', 'Add {{name}} to Telegram', { name: bot.name })

  const choose = (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button onClick={() => setStep({ kind: 'token' })} disabled={busy}>
          {t('bots.telegram.setup.useToken', 'Paste a bot token')}
        </Button>
        <Button variant="outline" onClick={() => void startPairing()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t('bots.telegram.setup.oneTap', 'Create a bot in one tap')}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          'bots.telegram.setup.tokenHint',
          'Create a bot with @BotFather on Telegram, then paste its token here.'
        )}
      </p>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(false)}>
          {t('bots.telegram.setup.cancel', 'Cancel')}
        </Button>
      </DialogFooter>
    </div>
  )

  const actions = {
    backToChoose: () => {
      setStep({ kind: 'choose' })
      setError(null)
    },
    close,
    clearWebhookAndConnect: () => void clearWebhookAndConnect(),
    checkClaim: (telegramBotId: string) => void checkClaim(telegramBotId),
    submitToken: (event: React.FormEvent) => void submitToken(event)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent surface="security" className="sm:max-w-lg">
        <ConnectorSetupHeader
          connector={TELEGRAM}
          title={title}
          intro={connectorSetupFor(bot, hostName)}
          done={step.kind === 'done'}
        />
        <TelegramSetupSteps
          bot={bot}
          step={step}
          actions={actions}
          choose={choose}
          token={token}
          setToken={setToken}
          busy={busy}
          error={error}
          privacy={privacy}
        />
      </DialogContent>
    </Dialog>
  )
}
