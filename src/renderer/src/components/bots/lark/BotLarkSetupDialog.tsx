// @protected-copy: drawn inside the security-surface setup dialog
import React, { useEffect, useRef, useState } from 'react'
import { Feather, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { botLarkCalls } from '@/lib/bot-connector-host-calls'
import { refreshBotHost } from '@/lib/bot-catalog'
import { openBotHostPageOrSay } from '@/lib/bot-host-page'
import {
  LARK_APP_ID_PATTERN,
  larkPermissionsImportJson,
  type LarkRegion
} from '../../../../../shared/connector-bot-lark-contract'
import type { Bot } from '../../../../../shared/bot-types'
import { ConnectorSetupHeader, connectorSetupFor } from '../connector-connect-parts'
import { useBotHostLabel } from '../use-bot-host-label'
import { botLarkErrorMessage } from './bot-lark-copy'
import { LarkSetupSteps, type LarkSetupStep } from './bot-lark-setup-steps'

const LARK = { id: 'lark', Icon: Feather } as const

type Step = LarkSetupStep | { kind: 'working' }

/** Add a Feishu/Lark app to a bot: scan to create an app, or paste an existing app's credentials. */
export function BotLarkSetupDialog({
  bot,
  appId: reconnectAppId,
  open,
  onOpenChange
}: {
  bot: Bot
  /** Set when reconnecting an app of this bot: its secret rotates in place. */
  appId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const hostName = useBotHostLabel(bot.hostId)
  const calls = botLarkCalls(bot.hostId)
  const [step, setStep] = useState<Step>({ kind: 'choose' })
  const [region, setRegion] = useState<LarkRegion>('feishu')
  const [manualRegion, setManualRegion] = useState<LarkRegion>('feishu')
  const [appId, setAppId] = useState(reconnectAppId ?? '')
  const [appSecret, setAppSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sessionRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopPolling = (): void => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  const cancelSession = (): void => {
    stopPolling()
    const sessionId = sessionRef.current
    sessionRef.current = null
    if (sessionId) {
      void calls.cancelQr({ sessionId })
    }
  }
  const close = (next: boolean): void => {
    if (!next) {
      cancelSession()
      setStep({ kind: 'choose' })
      setError(null)
      setAppSecret('')
      if (reconnectAppId) {
        setAppId(reconnectAppId)
      }
    }
    onOpenChange(next)
  }

  const pollQr = async (sessionId: string, intervalSec: number): Promise<void> => {
    const result = await calls.pollQr({ sessionId })
    if (sessionRef.current !== sessionId) {
      return
    }
    if (!result.ok) {
      setStep({ kind: 'failed', message: botLarkErrorMessage(result.error, hostName) })
      sessionRef.current = null
      return
    }
    const value = result.value
    if (value.status === 'pending' || value.status === 'domain_switched') {
      const next = value.nextIntervalSec || intervalSec
      timerRef.current = setTimeout(() => void pollQr(sessionId, next), Math.max(1, next) * 1000)
      return
    }
    sessionRef.current = null
    if (value.status === 'expired') {
      setStep({
        kind: 'failed',
        message: t('bots.lark.setup.qrExpired', 'The QR code expired. Start again.')
      })
      return
    }
    if (value.status === 'denied') {
      setStep({
        kind: 'failed',
        message: value.message ?? t('bots.lark.setup.qrDenied', 'Setup was declined. Start again.')
      })
      return
    }
    if (value.status === 'error') {
      setStep({ kind: 'failed', message: botLarkErrorMessage(value.error, hostName) })
      return
    }
    await refreshBotHost(bot.hostId)
    setStep({
      kind: 'done',
      app: value.app,
      ...(value.status === 'pending_admin' ? { approval: 'pending_admin' as const } : {}),
      ...(value.status === 'pending_enable' ? { approval: 'pending_enable' as const } : {})
    })
  }

  const startQr = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const result = await calls.startQr({ botId: bot.id, region })
    setBusy(false)
    if (!result.ok) {
      setError(botLarkErrorMessage(result.error, hostName))
      return
    }
    sessionRef.current = result.value.sessionId
    setStep({
      kind: 'qr',
      sessionId: result.value.sessionId,
      uri: result.value.verificationUriComplete,
      intervalSec: result.value.intervalSec,
      expiresAt: result.value.expiresAt
    })
    timerRef.current = setTimeout(
      () => void pollQr(result.value.sessionId, result.value.intervalSec),
      result.value.intervalSec * 1000
    )
  }

  const openQr = async (uri: string): Promise<void> => {
    await openBotHostPageOrSay(bot.hostId, uri, { bot, local: 'system' })
  }

  const copyPermissions = async (): Promise<void> => {
    await window.api.ui.writeClipboardText(larkPermissionsImportJson())
    toast.success(t('bots.lark.setup.permissionsCopied', 'Permissions copied'))
  }

  const submitManual = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmedAppId = appId.trim()
    const trimmedSecret = appSecret.trim()
    if (!trimmedAppId || !trimmedSecret || busy) {
      return
    }
    if (!LARK_APP_ID_PATTERN.test(trimmedAppId)) {
      setError(
        t('bots.lark.setup.appIdInvalid', 'An App ID looks like cli_ followed by 16 characters.')
      )
      return
    }
    setBusy(true)
    setError(null)
    const result = await calls.connectManual({
      botId: bot.id,
      region: manualRegion,
      appId: trimmedAppId,
      appSecret: trimmedSecret,
      ...(reconnectAppId ? { replaceAppId: reconnectAppId } : {})
    })
    setBusy(false)
    setAppSecret('')
    if (!result.ok) {
      setError(botLarkErrorMessage(result.error, hostName))
      return
    }
    const value = result.value
    if (value.status === 'auth_error') {
      setError(botLarkErrorMessage(value.error, hostName))
      return
    }
    await refreshBotHost(bot.hostId)
    setStep({
      kind: 'done',
      app: value.app,
      ...(value.status === 'pairing_needed' ? { pairingCode: value.pairingCode } : {}),
      ...(value.status === 'pending_admin' ? { approval: 'pending_admin' as const } : {}),
      ...(value.status === 'pending_enable' ? { approval: 'pending_enable' as const } : {})
    })
  }

  const checkApproval = async (targetAppId: string): Promise<void> => {
    setBusy(true)
    const result = await calls.checkApproval({ appId: targetAppId })
    setBusy(false)
    if (!result.ok) {
      toast.error(botLarkErrorMessage(result.error, hostName))
      return
    }
    if (result.value.status === 'auth_error') {
      toast.error(botLarkErrorMessage('invalid_credentials', hostName))
      return
    }
    await refreshBotHost(bot.hostId)
    setStep((current) =>
      current.kind === 'done'
        ? {
            ...current,
            ...(result.value.status === 'connected' ? { approval: undefined } : {})
          }
        : current
    )
  }

  const completePairing = async (targetAppId: string): Promise<void> => {
    setBusy(true)
    const result = await calls.completePairing({ appId: targetAppId })
    setBusy(false)
    if (!result.ok) {
      toast.error(botLarkErrorMessage(result.error, hostName))
      return
    }
    if (!result.value.paired) {
      toast.info(t('bots.lark.setup.pairingWaiting', 'No owner has paired with this app yet.'))
      return
    }
    await refreshBotHost(bot.hostId)
    setStep((current) =>
      current.kind === 'done' ? { ...current, pairingCode: undefined } : current
    )
  }

  useEffect(() => {
    return () => {
      stopPolling()
    }
  }, [])

  const title =
    step.kind === 'done'
      ? t('bots.lark.setup.isIn', '{{name}} is in Feishu/Lark', { name: bot.name })
      : reconnectAppId
        ? t('bots.lark.setup.reconnectTitle', 'Reconnect {{name}} in Feishu/Lark', {
            name: bot.name
          })
        : t('bots.lark.setup.title', 'Add {{name}} to Feishu/Lark', { name: bot.name })

  const actions = {
    startQr: () => void startQr(),
    pickManual: () => setStep({ kind: 'manual' }),
    openQr,
    copyPermissions,
    submitManual: (event: React.FormEvent) => void submitManual(event),
    checkApproval: (targetAppId: string) => void checkApproval(targetAppId),
    completePairing: (targetAppId: string) => void completePairing(targetAppId),
    close,
    backToChoose: () => {
      setStep({ kind: 'choose' })
      setError(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent surface="security" className="sm:max-w-lg">
        <ConnectorSetupHeader
          connector={LARK}
          title={title}
          intro={connectorSetupFor(bot, hostName)}
          done={step.kind === 'done'}
        />
        {step.kind === 'working' ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t('bots.lark.setup.checking', 'Checking Feishu/Lark\u2026')}
          </p>
        ) : (
          <LarkSetupSteps
            bot={bot}
            step={step}
            actions={actions}
            region={region}
            setRegion={setRegion}
            manualRegion={manualRegion}
            setManualRegion={setManualRegion}
            appId={appId}
            setAppId={setAppId}
            appSecret={appSecret}
            setAppSecret={setAppSecret}
            busy={busy}
            error={error}
            reconnectAppId={reconnectAppId}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
