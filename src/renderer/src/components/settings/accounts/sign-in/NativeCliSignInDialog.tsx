import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useLatestRef } from '@/hooks/useLatestRef'
import {
  requireWslAccountDistro,
  type LocalAccountRuntime
} from '@/lib/provider-accounts/account-runtime-label'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { isLostHostAnswer } from '@/runtime/provider-accounts/sign-in/host-sign-in-lost-answers'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import type { NativeCliAccountProvider } from '../../../../../../shared/agent-accounts/managed-account-types'
import type { NativeCliPrompt } from '../../../../../../shared/agent-accounts/native-cli-sign-in'
import { nativeCliSignInRun } from '../../../../../../shared/agent-accounts/native-cli-sign-in-run'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { ServiceIcon } from '../AccountServicePicker'
import { CopyButton } from './HostAccountSignInPrompt'

function failureText(t: Translate, code: string, cli: string, host: string): string {
  switch (code) {
    case 'unavailable':
      return t(
        'accounts.nativeCli.unavailable',
        'Install or update {{cli}} on {{host}}, then try again.',
        { cli, host }
      )
    case 'noPrompt':
    case 'expired':
      return t('accounts.nativeCli.expired', 'Sign-in timed out. Try again to get a new link.')
    case 'keychain':
      return t(
        'accounts.nativeCli.keychain',
        'Unlock or enable the system credential store on {{host}}, then try again.',
        { host }
      )
    case 'identity':
      return t('accounts.nativeCli.identity', 'Sign in with the same account to renew it.')
    case 'storage':
      return t(
        'accounts.nativeCli.storage',
        'Could not save the account on {{host}}. Check folder permissions and try again.',
        { host }
      )
    default:
      return t(
        'accounts.nativeCli.failed',
        'Could not finish signing in with {{cli}}. Check the connection to {{host}} and try again.',
        { cli, host }
      )
  }
}

export function NativeCliSignInDialog({
  provider,
  accountId,
  owner,
  runtime,
  onClose,
  onSaved
}: {
  provider: NativeCliAccountProvider
  accountId?: string
  owner: RuntimeClientTarget
  runtime: LocalAccountRuntime
  onClose: () => void
  onSaved: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const cli = provider === 'copilot' ? 'GitHub Copilot CLI' : 'Grok Build CLI'
  const host = runtime.label
  const [attempt, setAttempt] = useState(0)
  const [prompt, setPrompt] = useState<NativeCliPrompt>()
  const [failure, setFailure] = useState<string>()
  const saved = useLatestRef(onSaved)
  const translate = useLatestRef(t)
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const distro = runtime.runtime === 'wsl' ? (runtime.wslDistro ?? null) : undefined

  useEffect(() => {
    const target: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    const revision = environmentId
      ? captureRuntimeEnvironmentRequestRevision(environmentId)
      : undefined
    let disposed = false
    let run: ReturnType<typeof nativeCliSignInRun> | undefined
    async function start(): Promise<void> {
      if (disposed) {
        return
      }
      run = nativeCliSignInRun({
        provider,
        accountId,
        wslDistro: distro === undefined ? undefined : requireWslAccountDistro(distro),
        call: (method, params, timeoutMs) =>
          callRuntimeRpc(target, method, params, {
            timeoutMs,
            expectedEnvironmentPairingRevision: revision
          }),
        isLostAnswer: isLostHostAnswer,
        onChange: (status) => {
          if (!disposed && status.phase === 'waiting') {
            setPrompt(status.prompt)
          }
        }
      })
      const result = await run.run()
      if (!disposed) {
        toast.success(
          translate.current('accounts.nativeCli.saved', 'Signed in as {{account}}', {
            account: result.label
          })
        )
        saved.current()
      }
    }
    void Promise.resolve()
      .then(start)
      .catch((error: unknown) => {
        if (!disposed) {
          setPrompt(undefined)
          setFailure(error instanceof Error ? error.message : 'login')
        }
      })
    return () => {
      disposed = true
      if (run && !['signedIn', 'failed', 'cancelled'].includes(run.status?.phase ?? '')) {
        void run.cancel().catch(() => {})
      }
    }
  }, [provider, accountId, environmentId, distro, attempt, saved, translate])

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
              <ServiceIcon id={provider} />
              {t('accounts.nativeCli.title', 'Sign in with {{cli}}', { cli })}
            </span>
          </DialogTitle>
          <DialogDescription>
            {t(
              'accounts.nativeCli.destination',
              'After authorization, new sessions on {{host}} will use this account.',
              { host }
            )}
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failureText(t, failure, cli, host)}
          </p>
        ) : (
          <div className="space-y-3">
            <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoadingSpinner className="size-4" />
              {prompt
                ? t('accounts.nativeCli.waiting', 'Waiting for browser authorization…')
                : t('accounts.hostSignIn.starting', 'Starting sign-in on {{host}}…', { host })}
            </div>
            {prompt?.userCode && (
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">
                  {t('accounts.nativeCli.code', 'Enter this code on the sign-in page')}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="select-text font-mono text-lg font-semibold tracking-wider">
                    {prompt.userCode}
                  </code>
                  <CopyButton
                    text={prompt.userCode}
                    label={t('accounts.nativeCli.copyDeviceCode', 'Copy device code')}
                  />
                </div>
              </div>
            )}
            {prompt && (
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm">{new URL(prompt.url).hostname}</span>
                <CopyButton
                  text={prompt.url}
                  label={t('accounts.hostSignIn.copyLink', 'Copy link')}
                />
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('accounts.hostSignIn.cancel', 'Cancel')}
          </Button>
          {failure ? (
            <Button
              size="sm"
              onClick={() => {
                setFailure(undefined)
                setAttempt((value) => value + 1)
              }}
            >
              <RefreshCw />
              {t('accounts.nativeCli.retry', 'Try again')}
            </Button>
          ) : (
            prompt && (
              <Button
                size="sm"
                onClick={() => {
                  if (openAppHttpLink(prompt.url, { destination: 'system' }) === 'none') {
                    toast.error(
                      t('settings.cloudConsole.openFailed', 'Couldn’t open the browser. Try again.')
                    )
                  }
                }}
              >
                <ExternalLink />
                {t('accounts.nativeCli.open', 'Open sign-in page')}
              </Button>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
