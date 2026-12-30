import { Suspense, useSyncExternalStore } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import {
  answerClaudeAccountSwitchPrompt,
  getClaudeAccountSwitchPrompt,
  subscribeClaudeAccountSwitchPrompt
} from '@/lib/provider-accounts/claude-account-switch-sessions'
import {
  answerAntigravityAccountSwitchPrompt,
  getAntigravityAccountSwitchPrompt,
  subscribeAntigravityAccountSwitchPrompt
} from '@/lib/provider-accounts/antigravity-account-switch-sessions'
import {
  antigravityAccountSwitchCopy,
  claudeAccountSwitchCopy
} from '@/lib/provider-accounts/account-switch-copy'
import {
  answerUsageLimitAccountSwitchPrompt,
  getUsageLimitSwitchPrompt,
  subscribeUsageLimitSwitchPrompt
} from '@/lib/provider-accounts/usage-limit-account-switch'

const AccountSwitchPromptDialog = lazy(() => import('./AccountSwitchPromptDialog'))

export default function AccountSwitchDialog(): React.JSX.Element | null {
  const t = useTranslate()
  const usageLimitPrompt = useSyncExternalStore(
    subscribeUsageLimitSwitchPrompt,
    getUsageLimitSwitchPrompt,
    getUsageLimitSwitchPrompt
  )
  const claude = useSyncExternalStore(
    subscribeClaudeAccountSwitchPrompt,
    getClaudeAccountSwitchPrompt,
    getClaudeAccountSwitchPrompt
  )
  const antigravity = useSyncExternalStore(
    subscribeAntigravityAccountSwitchPrompt,
    getAntigravityAccountSwitchPrompt,
    getAntigravityAccountSwitchPrompt
  )
  const prompt = usageLimitPrompt ?? claude ?? antigravity
  if (!prompt) {
    return null
  }
  const provider = prompt.usageLimit?.provider ?? (claude ? 'claude' : 'antigravity')
  const answer = claude ? answerClaudeAccountSwitchPrompt : answerAntigravityAccountSwitchPrompt
  return (
    <Suspense fallback={null}>
      <AccountSwitchPromptDialog
        key={`${usageLimitPrompt ? 'limit' : provider}:${prompt.id}`}
        prompt={prompt}
        copy={
          provider === 'antigravity' ? antigravityAccountSwitchCopy(t) : claudeAccountSwitchCopy(t)
        }
        onAnswer={
          usageLimitPrompt
            ? (action, options) => {
                void answerUsageLimitAccountSwitchPrompt(
                  usageLimitPrompt,
                  action,
                  options?.continuations
                )
              }
            : answer
        }
      />
    </Suspense>
  )
}
