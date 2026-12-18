import { useRef, useState } from 'react'
import { KeyRound, Link, Loader2, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'

export function AccountRowMoreMenu({
  accountLabel,
  onRename,
  renameDisabled,
  renaming,
  signInAgainLabel,
  onSignInAgain,
  onEdit,
  editLabel,
  editing = false,
  onCopySignInLink,
  signingIn,
  actionsDisabled,
  onRemove,
  t
}: {
  accountLabel: string
  onRename: () => void
  renameDisabled: boolean
  renaming: boolean
  signInAgainLabel?: string
  onSignInAgain?: () => void
  onEdit?: () => void
  editLabel?: string
  editing?: boolean
  onCopySignInLink?: () => void
  signingIn: boolean
  actionsDisabled: boolean
  onRemove: () => void
  t: Translate
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const openingRename = useRef(false)
  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(value) => {
        if (value) {
          openingRename.current = false
        }
        setOpen(value)
      }}
    >
      <Tooltip open={open ? false : undefined}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('accounts.rowMenu.moreActionsFor', 'More actions for {{label}}', {
                label: accountLabel
              })}
              aria-busy={renaming || signingIn || editing}
              data-saved-account-actions
              onClick={(event) => event.stopPropagation()}
            >
              {renaming || signingIn || editing ? (
                <Loader2 className="animate-spin" />
              ) : (
                <MoreHorizontal />
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {t('accounts.rowMenu.moreActions', 'More actions')}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        onClick={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          if (openingRename.current) {
            openingRename.current = false
            event.preventDefault()
          }
        }}
      >
        <DropdownMenuItem
          disabled={renameDisabled || renaming || actionsDisabled}
          onSelect={() => {
            openingRename.current = true
            onRename()
          }}
        >
          <Pencil />
          {t('accounts.rename.action', 'Rename')}
        </DropdownMenuItem>
        {onEdit ? (
          <DropdownMenuItem disabled={actionsDisabled} onSelect={onEdit}>
            <KeyRound />
            {editLabel ?? t('accounts.openCodeApi.edit', 'Edit')}
          </DropdownMenuItem>
        ) : null}
        {onSignInAgain ? (
          <DropdownMenuItem disabled={actionsDisabled} onSelect={onSignInAgain}>
            <RefreshCw />
            {signInAgainLabel ?? t('accounts.claude.signInAgain', 'Sign in again')}
          </DropdownMenuItem>
        ) : null}
        {onCopySignInLink ? (
          <DropdownMenuItem disabled={actionsDisabled} onSelect={onCopySignInLink}>
            <Link />
            {t('accounts.claude.copySignInLink', 'Copy sign-in link instead')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={actionsDisabled} onSelect={onRemove}>
          <Trash2 />
          {t('auto.components.settings.AccountsPane.db209ee572', 'Remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
