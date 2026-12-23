import { memo, useState } from 'react'
import { ChevronDown, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import {
  nativeChatAccountChoiceValue,
  nativeChatAccountSelectionForChoice,
  type NativeChatAccountChoice
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-account-choice'
import type { NativeChatAccountPickerState } from './use-native-chat-account-picker'

function accountChoiceDetail(
  choice: NativeChatAccountChoice,
  current: boolean,
  t: ReturnType<typeof useTranslate>
): string | null {
  if (choice.detail) {
    return choice.detail
  }
  if (choice.disabledReason === 'signed-out') {
    return t('accounts.claude.signInRequired', 'Sign in again to use this account')
  }
  if (choice.disabledReason === 'mismatched-login') {
    return t(
      'components.native-chat.composer.accountMismatch',
      'Saved login is for another account'
    )
  }
  if (choice.disabledReason === 'unavailable') {
    return t('components.native-chat.composer.accountUnavailableHint', 'Not available on this host')
  }
  return current
    ? t('components.native-chat.composer.accountForNextMessage', 'Used for the next message')
    : null
}

function NativeChatAccountPickerInner({
  state
}: {
  state: NativeChatAccountPickerState
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  useUiLanguageRevision()
  const selected =
    state.choices.find(
      (choice) =>
        nativeChatAccountChoiceValue(choice.selection) ===
        nativeChatAccountChoiceValue(state.selection)
    ) ?? state.choices[0]
  const title = t('components.native-chat.composer.account', 'Account')
  const label = selected?.label ?? title
  const hint = selected?.detail ?? null
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('components.native-chat.composer.accountPill', '{{title}} {{label}}', {
                title,
                label
              })}
              className="max-w-40 min-w-0 shrink"
            >
              <UserRound className="size-3.5 shrink-0" aria-hidden />
              <span data-composer-label className="truncate">
                {label}
              </span>
              <ChevronDown className="size-3 shrink-0" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} collisionPadding={8}>
          <div className="max-w-72 space-y-0.5 break-words">
            <div>{label}</div>
            {hint ? <div className="opacity-70">{hint}</div> : null}
          </div>
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        side="top"
        collisionPadding={8}
        className="w-80 max-w-(--radix-dropdown-menu-content-available-width)"
      >
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('components.native-chat.composer.accountForNextMessage', 'Used for the next message')}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-label={title}
          value={nativeChatAccountChoiceValue(state.selection)}
          onValueChange={(value) => {
            const selection = nativeChatAccountSelectionForChoice(value)
            state.setSelection(selection)
            setOpen(false)
          }}
        >
          {state.choices.map((choice) => {
            const value = nativeChatAccountChoiceValue(choice.selection)
            const choiceDetail = accountChoiceDetail(
              choice,
              value === nativeChatAccountChoiceValue(state.selection),
              t
            )
            return (
              <DropdownMenuRadioItem
                key={value}
                value={value}
                disabled={choice.disabledReason !== undefined}
                onSelect={() => setOpen(false)}
              >
                <div className="min-w-0 py-0.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{choice.label}</span>
                  </div>
                  {choiceDetail ? (
                    <div className="text-xs font-normal text-muted-foreground">{choiceDetail}</div>
                  ) : null}
                </div>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const NativeChatAccountPicker = memo(NativeChatAccountPickerInner)
