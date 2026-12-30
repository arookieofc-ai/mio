// @protected-copy: drawn inside the security-surface setup dialog
import React, { useId } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHostPageOrSay } from '@/lib/bot-host-page'
import type { ConnectorTelegramBotStatus } from '../../../../../shared/connector-bot-telegram-contract'
import type { Bot } from '../../../../../shared/bot-types'

export type TelegramSetupActions = {
  backToChoose: () => void
  close: (open: boolean) => void
  clearWebhookAndConnect: () => void
  checkClaim: (telegramBotId: string) => void
  submitToken: (event: React.FormEvent) => void
}

export type TelegramSetupStep =
  | { kind: 'choose' }
  | { kind: 'token' }
  | { kind: 'pairing'; pairingId: string; suggestedUsername: string; deepLink: string }
  | { kind: 'webhook'; pairingId: string }
  | { kind: 'claim'; telegramBotId: string; bot: ConnectorTelegramBotStatus; code: string }
  | { kind: 'done'; bot: ConnectorTelegramBotStatus }
  | { kind: 'failed'; message: string }

export function TelegramSetupSteps({
  bot,
  step,
  actions,
  choose,
  token,
  setToken,
  busy,
  error,
  privacy
}: {
  bot: Bot
  step: TelegramSetupStep
  actions: TelegramSetupActions
  choose: React.JSX.Element
  token: string
  setToken: (value: string) => void
  busy: boolean
  error: string | null
  privacy: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const tokenInputId = useId()
  if (step.kind === 'failed') {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-destructive">
          {step.message}
        </p>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              actions.backToChoose()
              actions.backToChoose()
            }}
          >
            {t('bots.telegram.setup.cancel', 'Cancel')}
          </Button>
          <Button onClick={() => actions.backToChoose()}>
            {t('bots.telegram.setup.retry', 'Try again')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'pairing') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.telegram.setup.pairingHint',
            'Open the link to create @{{username}} on Telegram and approve it there.',
            { username: step.suggestedUsername }
          )}
        </p>
        <Button
          variant="outline"
          className="w-full"
          onClick={() =>
            void openBotHostPageOrSay(bot.hostId, step.deepLink, { bot, local: 'system' })
          }
        >
          {t('bots.telegram.setup.openTelegram', 'Open in Telegram')}
          <ExternalLink />
        </Button>
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t('bots.telegram.setup.pairingWaiting', 'Waiting for approval…')}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => actions.close(false)}>
            {t('bots.telegram.setup.cancel', 'Cancel')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'webhook') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.telegram.setup.webhookHint',
            'This bot already sends updates somewhere else. Clear that webhook to connect it here instead?'
          )}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => actions.close(false)}>
            {t('bots.telegram.setup.cancel', 'Cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void actions.clearWebhookAndConnect()}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t('bots.telegram.setup.clearWebhook', 'Clear webhook and connect')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'claim') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.telegram.setup.claimHint',
            'To claim this bot, its owner sends this code in a direct message to @{{username}}:',
            { username: step.bot.botUsername }
          )}
        </p>
        <p className="font-mono text-sm">{step.code}</p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void actions.checkClaim(step.telegramBotId)}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t('bots.telegram.setup.claimDone', 'I sent the code')}
        </Button>
        <DialogFooter>
          <Button variant="outline" onClick={() => actions.close(false)}>
            {t('bots.telegram.setup.cancel', 'Cancel')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'done') {
    return (
      <div className="space-y-4">
        <p className="text-sm">
          {t('bots.telegram.setup.connectedAs', 'Connected as @{{handle}}', {
            handle: step.bot.botUsername.replace(/^@/, '')
          })}
          {step.bot.botName ? (
            <span className="text-muted-foreground"> · {step.bot.botName}</span>
          ) : null}
          {step.bot.ownerName ? (
            <span className="text-muted-foreground"> · {step.bot.ownerName}</span>
          ) : null}
        </p>
        {privacy ? <p className="text-sm text-muted-foreground">{privacy}</p> : null}
        <DialogFooter>
          <Button onClick={() => actions.close(false)}>
            {t('bots.telegram.setup.done', 'Done')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'token') {
    return (
      <form className="space-y-4" onSubmit={(event) => actions.submitToken(event)}>
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.telegram.setup.tokenHint',
            'Create a bot with @BotFather on Telegram, then paste its token here.'
          )}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor={tokenInputId}>{t('bots.telegram.setup.token', 'Bot token')}</Label>
          <Input
            id={tokenInputId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            disabled={busy}
            aria-invalid={error !== null}
            onChange={(event) => setToken(event.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => actions.backToChoose()}
            disabled={busy}
          >
            {t('bots.telegram.setup.back', 'Back')}
          </Button>
          <Button type="submit" disabled={busy || !token.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t('bots.telegram.setup.connect', 'Connect')}
          </Button>
        </DialogFooter>
      </form>
    )
  }
  return choose
}
