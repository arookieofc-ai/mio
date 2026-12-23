// @protected-copy: drawn inside the security-surface setup dialog
import React, { useId } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHostPageOrSay } from '@/lib/bot-host-page'
import {
  larkEndpoints,
  type ConnectorLarkAppStatus,
  type LarkRegion
} from '../../../../../shared/connector-bot-lark-contract'
import type { Bot } from '../../../../../shared/bot-types'

export type LarkSetupActions = {
  startQr: () => void
  pickManual: () => void
  openQr: (uri: string) => void
  copyPermissions: () => void
  submitManual: (event: React.FormEvent) => void
  checkApproval: (appId: string) => void
  completePairing: (appId: string) => void
  close: (open: boolean) => void
  backToChoose: () => void
}

export type LarkSetupStep =
  | { kind: 'choose' }
  | { kind: 'qr'; sessionId: string; uri: string; intervalSec: number; expiresAt: number }
  | { kind: 'manual' }
  | {
      kind: 'done'
      app: ConnectorLarkAppStatus
      pairingCode?: string
      approval?: 'pending_admin' | 'pending_enable'
    }
  | { kind: 'failed'; message: string }

export function RegionField({
  value,
  onChange,
  disabled
}: {
  value: LarkRegion
  onChange: (region: LarkRegion) => void
  disabled?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('bots.lark.setup.region', 'Region')}</Label>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next === 'feishu' || next === 'lark') {
            onChange(next)
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="feishu">
            {t('bots.lark.setup.regionFeishu', 'Feishu (China)')}
          </SelectItem>
          <SelectItem value="lark">
            {t('bots.lark.setup.regionLark', 'Lark (International)')}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

export function LarkSetupSteps({
  bot,
  step,
  actions,
  region,
  setRegion,
  manualRegion,
  setManualRegion,
  appId,
  setAppId,
  appSecret,
  setAppSecret,
  busy,
  error,
  reconnectAppId
}: {
  bot: Bot
  step: LarkSetupStep
  actions: LarkSetupActions
  region: LarkRegion
  setRegion: (region: LarkRegion) => void
  manualRegion: LarkRegion
  setManualRegion: (region: LarkRegion) => void
  appId: string
  setAppId: (value: string) => void
  appSecret: string
  setAppSecret: (value: string) => void
  busy: boolean
  error: string | null
  reconnectAppId?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const appIdInputId = useId()
  const appSecretInputId = useId()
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
            {t('bots.lark.setup.cancel', 'Cancel')}
          </Button>
          <Button onClick={() => actions.backToChoose()}>
            {t('bots.lark.setup.retry', 'Try again')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'qr') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.lark.setup.qrHint',
            'Open the link, scan the code with Feishu/Lark, and approve the app there.'
          )}
        </p>
        <Button variant="outline" className="w-full" onClick={() => void actions.openQr(step.uri)}>
          {t('bots.lark.setup.openQr', 'Open the QR page')}
          <ExternalLink />
        </Button>
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t('bots.lark.setup.qrWaiting', 'Waiting for approval…')}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => actions.close(false)}>
            {t('bots.lark.setup.cancel', 'Cancel')}
          </Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'done') {
    const app = step.app
    return (
      <div className="space-y-4">
        <p className="text-sm">
          {t('bots.lark.setup.connectedAs', 'Connected as {{name}}', {
            name: app.botName ?? app.appId
          })}
          {app.tenantName ? (
            <span className="text-muted-foreground"> · {app.tenantName}</span>
          ) : null}
        </p>
        {step.pairingCode ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t(
                'bots.lark.setup.pairingHint',
                'To claim this bot, its owner sends this code in a direct message to it:'
              )}
            </p>
            <p className="font-mono text-sm">{step.pairingCode}</p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void actions.completePairing(app.appId)}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t('bots.lark.setup.pairingDone', 'I sent the code')}
            </Button>
          </div>
        ) : null}
        {step.approval ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {step.approval === 'pending_admin'
                ? t(
                    'bots.lark.setup.pendingAdmin',
                    'An admin still has to approve this app in the Developer Console before it can answer groups.'
                  )
                : t(
                    'bots.lark.setup.pendingEnable',
                    'Enable this app in the Developer Console before it can answer.'
                  )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void actions.checkApproval(app.appId)}
              >
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t('bots.lark.setup.checkApproval', 'Check approval')}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void openBotHostPageOrSay(bot.hostId, larkEndpoints(app.region).consoleUrl, {
                    bot,
                    local: 'system'
                  })
                }
              >
                {t('bots.lark.setup.openConsole', 'Open the Developer Console')}
                <ExternalLink />
              </Button>
            </div>
          </div>
        ) : null}
        <DialogFooter>
          <Button onClick={() => actions.close(false)}>{t('bots.lark.setup.done', 'Done')}</Button>
        </DialogFooter>
      </div>
    )
  }
  if (step.kind === 'manual') {
    return (
      <form className="space-y-4" onSubmit={(event) => actions.submitManual(event)}>
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => void actions.copyPermissions()}
          >
            {t('bots.lark.setup.copyPermissions', 'Copy permissions to import')}
          </Button>
          <p className="text-sm text-muted-foreground">
            {t(
              'bots.lark.setup.manualHint',
              'In the Developer Console, create a Custom App, import the permissions, publish it, then copy its App ID and App Secret here.'
            )}
          </p>
        </div>
        <RegionField
          value={manualRegion}
          onChange={setManualRegion}
          disabled={busy || Boolean(reconnectAppId)}
        />
        <div className="space-y-1.5">
          <Label htmlFor={appIdInputId}>{t('bots.lark.setup.appId', 'App ID')}</Label>
          <Input
            id={appIdInputId}
            autoComplete="off"
            spellCheck={false}
            value={appId}
            disabled={busy || Boolean(reconnectAppId)}
            aria-invalid={error !== null}
            onChange={(event) => setAppId(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={appSecretInputId}>{t('bots.lark.setup.appSecret', 'App Secret')}</Label>
          <Input
            id={appSecretInputId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={appSecret}
            disabled={busy}
            aria-invalid={error !== null}
            onChange={(event) => setAppSecret(event.target.value)}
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
            {t('bots.lark.setup.back', 'Back')}
          </Button>
          <Button type="submit" disabled={busy || !appId.trim() || !appSecret.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t('bots.lark.setup.connect', 'Connect')}
          </Button>
        </DialogFooter>
      </form>
    )
  }
  return (
    <div className="space-y-4">
      <RegionField value={region} onChange={setRegion} disabled={busy} />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button onClick={() => actions.startQr()} disabled={busy || Boolean(reconnectAppId)}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t('bots.lark.setup.scanCreate', 'Scan to create an app')}
        </Button>
        <Button variant="outline" onClick={() => actions.pickManual()} disabled={busy}>
          {t('bots.lark.setup.manual', 'Enter App ID and Secret')}
        </Button>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => actions.close(false)}>
          {t('bots.lark.setup.cancel', 'Cancel')}
        </Button>
      </DialogFooter>
    </div>
  )
}
