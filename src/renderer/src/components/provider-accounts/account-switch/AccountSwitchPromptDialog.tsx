import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { AccountSwitchSessionTree } from './AccountSwitchSessionTree'
import type {
  AccountSwitchPrompt,
  AccountSwitchPromptAnswer
} from '@/lib/provider-accounts/account-switch-prompt'
import type { AccountSwitchCopy } from '@/lib/provider-accounts/account-switch-copy'

/** Asks, after an account switch, which terminals still running the agent on the old account restart. */
export default function AccountSwitchPromptDialog({
  prompt,
  copy,
  onAnswer
}: {
  prompt: AccountSwitchPrompt
  copy: AccountSwitchCopy
  onAnswer: AccountSwitchPromptAnswer
}): React.JSX.Element {
  const t = useTranslate()
  const [dontAskAgain, setDontAskAgain] = useState(false)
  const { onAccount, elsewhere, cantMove } = prompt.sessions
  // Only sessions on the outgoing account start ticked.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(onAccount.map((session) => session.ptyId))
  )
  const [continuations, setContinuations] = useState<ReadonlySet<string>>(
    () =>
      new Set((prompt.continuations ?? []).filter((chat) => chat.eligible).map((chat) => chat.id))
  )
  const chatsToContinue = (prompt.continuations ?? []).filter(
    (chat) => chat.eligible && continuations.has(chat.id)
  )
  const listedCount =
    onAccount.length + elsewhere.length + cantMove.length + (prompt.continuations?.length ?? 0)
  const chosen = [...onAccount, ...elsewhere]
    .map((session) => session.ptyId)
    .filter((ptyId) => ticked.has(ptyId))
  const toggle = (ptyId: string, checked: boolean): void => {
    setTicked((current) => {
      const next = new Set(current)
      if (checked) {
        next.add(ptyId)
      } else {
        next.delete(ptyId)
      }
      return next
    })
  }
  const continuationCount = prompt.continuations?.filter((chat) => chat.eligible).length ?? 0
  const sessionsBody = copy.body({
    count: onAccount.length,
    fresh: onAccount.filter((session) => session.reason).length,
    previous: prompt.previousAccountLabel,
    next: prompt.nextAccountLabel
  })
  const continuationBody =
    continuationCount > 0
      ? t(
          'accounts.claude.switchSessions.continuationsBody',
          '{{count}} chats reached a usage limit. Continue them on {{next}}?',
          {
            count: continuationCount,
            next: prompt.nextAccountLabel,
            defaultValue_one: '{{count}} chat reached a usage limit. Continue it on {{next}}?'
          }
        )
      : ''
  const description = prompt.review
    ? copy.reviewBody(elsewhere.length + cantMove.length, prompt.nextAccountLabel)
    : [onAccount.length > 0 || !continuationBody ? sessionsBody : '', continuationBody]
        .filter(Boolean)
        .join(' ')
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Closing keeps sessions as-is without undoing the account switch.
        if (!open) {
          onAnswer('keep', { dontAskAgain })
        }
      }}
    >
      <DialogContent
        data-session-list={listedCount > 1}
        className="sm:max-w-md sm:data-[session-list=true]:max-w-lg"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>
            {t('accounts.claude.switchSessions.title', 'Switched to {{account}}', {
              account: prompt.nextAccountLabel
            })}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {(listedCount > 1 || prompt.review || (prompt.continuations?.length ?? 0) > 0) && (
          <>
            {(onAccount.length > 0 || elsewhere.length > 0 || cantMove.length > 0) && (
              <AccountSwitchSessionTree
                copy={copy}
                sessions={prompt.sessions}
                previousAccountLabel={prompt.previousAccountLabel}
                selected={ticked}
                onToggle={toggle}
              />
            )}
            {prompt.continuations && prompt.continuations.length > 0 && (
              <div className="space-y-1.5">
                {prompt.continuations.map((chat) => (
                  <label
                    key={chat.id}
                    className="flex min-w-0 items-start gap-2.5 rounded-md border border-border/70 px-2.5 py-2"
                  >
                    <Checkbox
                      disabled={!chat.eligible}
                      checked={continuations.has(chat.id)}
                      onCheckedChange={(checked) =>
                        setContinuations((current) => {
                          const next = new Set(current)
                          if (checked === true) {
                            next.add(chat.id)
                          } else {
                            next.delete(chat.id)
                          }
                          return next
                        })
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{chat.title ?? chat.id}</span>
                      {chat.model && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {chat.model}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </>
        )}
        {/* Why hidden on review: restarting automatically is already the setting. */}
        {!prompt.review && !prompt.usageLimit && (
          <label className="flex min-w-0 items-start gap-2.5">
            <Checkbox
              checked={dontAskAgain}
              onCheckedChange={(checked) => setDontAskAgain(checked === true)}
              className="mt-0.5"
            />
            <span className="min-w-0 space-y-0.5">
              <span className="block text-sm">
                {t(
                  'accounts.claude.switchSessions.dontAskAgain',
                  "Don't ask again (restart automatically)"
                )}
              </span>
              <span className="block text-xs text-muted-foreground">
                {t(
                  'accounts.claude.switchSessions.dontAskAgainHint',
                  'You can turn this off in Settings → AI Provider Accounts.'
                )}
              </span>
            </span>
          </label>
        )}
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onAnswer('keep', { dontAskAgain })}
          >
            {t('accounts.claude.switchSessions.keep', 'Keep as is')}
          </Button>
          <Button
            type="button"
            size="sm"
            autoFocus
            disabled={chosen.length === 0 && chatsToContinue.length === 0}
            onClick={() =>
              onAnswer('restart', {
                ptyIds: chosen,
                dontAskAgain,
                continuations: chatsToContinue
              })
            }
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {prompt.continuations
              ? chatsToContinue.length <= 1
                ? t('accounts.claude.switchSessions.resumeChats', 'Continue selected chat')
                : t('accounts.claude.switchSessions.resumeChatsCount', 'Continue {{count}} chats', {
                    count: chatsToContinue.length
                  })
              : chosen.length <= 1
                ? t('accounts.claude.switchSessions.restartOne', 'Restart session')
                : t('accounts.claude.switchSessions.restartCount', 'Restart {{count}} sessions', {
                    count: chosen.length,
                    defaultValue_one: 'Restart {{count}} session'
                  })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
