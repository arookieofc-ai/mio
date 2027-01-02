import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

export type CopyMioIdMenuItemCopy = {
  label: string
  tooltip: string
  copied: string
  failed: string
}

// Module level: React Compiler can't lower try/catch/finally inside a component.
async function copyMioId(
  resolveMioSessionId: () => Promise<string | null>,
  copy: CopyMioIdMenuItemCopy,
  onSettled: (() => void) | undefined
): Promise<void> {
  try {
    const mioSessionId = await resolveMioSessionId()
    if (mioSessionId) {
      await window.api.ui.writeClipboardText(mioSessionId)
      toast.success(copy.copied)
    } else {
      toast.error(copy.failed)
    }
  } catch {
    toast.error(copy.failed)
  } finally {
    onSettled?.()
  }
}

/** Copies a Mio id the host resolves at click, `mio_session_id:<id>`; null resolves as a failure. */
export function CopyMioIdMenuItem({
  resolveMioSessionId,
  copy,
  icon,
  onSettled
}: {
  resolveMioSessionId: () => Promise<string | null>
  copy: CopyMioIdMenuItemCopy
  icon?: React.ReactNode
  onSettled?: () => void
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuItem onSelect={() => void copyMioId(resolveMioSessionId, copy, onSettled)}>
          {icon}
          {copy.label}
        </DropdownMenuItem>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="max-w-[220px]">
        {copy.tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

/** Copies the chat's Mio session ID from the host: `mio_session_id:<root>`, which `/clear` keeps. */
export function NativeChatCopyMioSessionIdMenuItem({
  resolveMioSessionId,
  icon,
  inCopyIdSubmenu = false
}: {
  resolveMioSessionId: () => Promise<string | null>
  icon?: React.ReactNode
  inCopyIdSubmenu?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <CopyMioIdMenuItem
      resolveMioSessionId={resolveMioSessionId}
      icon={icon ?? (inCopyIdSubmenu ? undefined : <Copy />)}
      copy={{
        label: inCopyIdSubmenu
          ? t('components.terminalPane.TerminalContextMenu.copyMioSessionId', 'Mio Session ID')
          : t('components.native-chat.contextMenu.copyMioSessionId', 'Copy Mio Session ID'),
        tooltip: t(
          'components.native-chat.contextMenu.mioSessionIdTooltip',
          "Mio's ID for this chat, separate from the agent CLI's own session ID. Agents use it to refer to each other through Mio."
        ),
        copied: t('components.native-chat.contextMenu.mioSessionIdCopied', 'Mio session ID copied'),
        failed: t(
          'components.native-chat.contextMenu.mioSessionIdCopyFailed',
          'Unable to copy Mio session ID'
        )
      }}
    />
  )
}
