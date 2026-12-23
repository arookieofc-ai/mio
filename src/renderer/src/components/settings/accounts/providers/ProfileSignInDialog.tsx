import { useState } from 'react'
import { Check, Copy, Download, RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogContent,
  DialogFooter
} from '../../../ui/dialog'
import { ServiceIcon } from '../AccountServicePicker'
import { serviceName } from '../account-services'

export function ProfileSignInDialog({
  id,
  host,
  wsl,
  onClose,
  onImport,
  onRefresh
}: {
  id: string
  host: string
  wsl: boolean
  onClose: () => void
  onImport: () => void
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const integration = id === 'copilot' ? 'github-copilot' : id === 'gemini' ? 'google' : id
  const provider = id === 'devin' ? 'devin' : 'opencode'
  const suffix =
    id !== provider && /^[a-z0-9][a-z0-9._-]*$/i.test(integration)
      ? ` --integration ${integration}`
      : ''
  const command = `mio account add --agent ${provider}${suffix}`
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent size="form">
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <ServiceIcon id={id} />
              {serviceName(id)}
            </span>
          </DialogTitle>
          <DialogDescription>
            {wsl
              ? t(
                  'accounts.directory.guestLogin',
                  'Sign in using Mio inside {{host}}, or import a saved Magpie login from this distribution.',
                  { host }
                )
              : t(
                  'accounts.directory.runLogin',
                  'Run this in a terminal on {{host}} and complete sign-in. Refresh here when you finish.',
                  { host }
                )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-2">
          <code className="min-w-0 flex-1 select-text wrap-anywhere text-xs">{command}</code>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t('accounts.managedData.add', 'Copy setup command')}
            onClick={() =>
              void window.api.ui
                .writeClipboardText(command)
                .then(() => setCopied(true))
                .catch(() => setFailed(true))
            }
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        {failed && (
          <p role="alert" className="text-xs text-destructive">
            {t('accounts.hostSignIn.copyFailed', 'Could not copy')}
          </p>
        )}
        {provider === 'opencode' && id !== 'opencode' && (
          <p className="text-xs text-muted-foreground">
            {t(
              'accounts.directory.integration',
              'Requires the {{service}} integration in OpenCode on this host.',
              { service: serviceName(id) }
            )}
          </p>
        )}
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onImport}>
            <Download />
            {t('accounts.magpieAccounts.title', 'Import from Magpie')}
          </Button>
          <Button size="sm" onClick={onRefresh}>
            <RefreshCw />
            {t('accounts.managedData.refresh', 'Refresh accounts')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
