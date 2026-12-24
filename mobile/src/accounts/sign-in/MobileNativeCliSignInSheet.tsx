import { useEffect, useState } from 'react'
import { CircleAlert } from 'lucide-react-native'
import type { NativeCliAccountProvider } from '../../../../src/shared/agent-accounts/managed-account-types'
import type { NativeCliPrompt } from '../../../../src/shared/agent-accounts/native-cli-sign-in'
import { nativeCliSignInRun } from '../../../../src/shared/agent-accounts/native-cli-sign-in-run'
import { BottomDrawer } from '../../components/bottom-drawer/BottomDrawer'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { SheetHeader } from '../../components/nav-bar/SheetHeader'
import { useLatestRefAlways } from '../../hooks/use-latest-ref'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { DeviceCodeSteps } from './MobileHostAccountSignInSheet'
import { phoneNativeCliTransport } from './host-account-sign-in-operations'

export function MobileNativeCliSignInSheet({
  client,
  provider,
  accountId,
  hostName,
  onCancel,
  onSaved
}: {
  client: RpcClient
  provider: NativeCliAccountProvider
  accountId?: string
  hostName: string
  onCancel: () => void
  onSaved: (label: string) => void
}) {
  const t = useMobileTranslation()
  const [attempt, setAttempt] = useState(0)
  const [prompt, setPrompt] = useState<NativeCliPrompt>()
  const [failure, setFailure] = useState<string>()
  const saved = useLatestRefAlways(onSaved)
  useEffect(() => {
    let disposed = false
    const run = nativeCliSignInRun({
      provider,
      accountId,
      ...phoneNativeCliTransport(client),
      onChange: (status) => {
        if (!disposed && status.phase === 'waiting') {
          setPrompt(status.prompt)
        }
      }
    })
    void Promise.resolve().then(async () => {
      if (disposed) {
        return
      }
      try {
        const result = await run.run()
        if (!disposed && result.label) {
          saved.current(result.label)
        }
      } catch (error) {
        if (!disposed) {
          setFailure(error instanceof Error ? error.message : 'login')
        }
      }
    })
    return () => {
      disposed = true
      if (!['signedIn', 'cancelled', 'failed'].includes(run.status?.phase ?? '')) {
        void run.cancel().catch(() => {})
      }
    }
  }, [provider, accountId, client, attempt, saved])
  const cli = provider === 'copilot' ? 'GitHub Copilot CLI' : 'Grok Build CLI'
  return (
    <BottomDrawer visible onClose={onCancel}>
      <SheetHeader
        title={cli}
        subtitle={t('accounts.hostSignIn.savedOn', 'Saved on {{host}}', { host: hostName })}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onCancel }}
      />
      {failure ? (
        <MobileStateView
          icon={CircleAlert}
          title={
            failure === 'identity'
              ? t('accounts.nativeCli.identity', 'Sign in with the same account to renew it.')
              : t('accounts.nativeCli.failed', 'Check {{cli}} on {{host}} and try again.', {
                  cli,
                  host: hostName
                })
          }
          action={{
            label: t('accounts.hostSignIn.tryAgain', 'Try again'),
            onPress: () => {
              setPrompt(undefined)
              setFailure(undefined)
              setAttempt((value) => value + 1)
            }
          }}
        />
      ) : prompt ? (
        <DeviceCodeSteps url={prompt.url} userCode={prompt.userCode} />
      ) : (
        <MobileStateView
          loading
          title={t('accounts.hostSignIn.starting', 'Starting sign-in on {{host}}…', {
            host: hostName
          })}
        />
      )}
    </BottomDrawer>
  )
}
