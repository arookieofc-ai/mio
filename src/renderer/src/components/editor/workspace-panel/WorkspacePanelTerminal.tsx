import { useMemo } from 'react'
import { ChevronDown, SquareTerminal } from 'lucide-react'
import { AgentTerminalPreview } from '@/components/dashboard/terminal-preview/AgentTerminalPreview'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { ShellIcon } from '@/components/terminal/shells/ShellIcon'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkspacePanelRequest } from './workspace-panel-state'
import {
  buildWorkspacePanelWindowsShellMenu,
  useWorkspacePanelShellModel
} from './workspace-panel-terminal-shell'
import { useWorkspacePanelTerminalViewModel } from './workspace-panel-terminal-view-model'

export default function WorkspacePanelTerminal({ request }: { request: WorkspacePanelRequest }) {
  const t = useTranslate()
  const shellRuntime = useWorkspacePanelShellModel(request.worktreeId, request.hostId)
  const showWindowsShellMenu = shellRuntime.showWindowsShellMenu
  const shellEntries = useMemo(
    () => buildWorkspacePanelWindowsShellMenu(shellRuntime, t, showWindowsShellMenu),
    [shellRuntime, showWindowsShellMenu, t]
  )
  const {
    session,
    ptyId,
    sourceTabId,
    terminalInput,
    shellStarting,
    createNewTerminal,
    createNewTerminalForShell,
    focusBrowser,
    onPtyGone,
    onRequestClose,
    newTerminalLabel,
    terminalStartingLabel,
    terminalFailedLabel,
    panelTerminalLabel,
    reusingTerminalLabel
  } = useWorkspacePanelTerminalViewModel(request, shellRuntime)

  const shellMenu = shellEntries ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="xs" variant="outline" disabled={shellStarting}>
          <SquareTerminal />
          {newTerminalLabel}
          <ChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => createNewTerminal()}>
          <SquareTerminal className="size-3.5" />
          {newTerminalLabel}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {shellEntries.map((entry) => (
          <DropdownMenuItem
            key={entry.shell}
            onSelect={() => createNewTerminalForShell(entry.shell)}
          >
            <ShellIcon shell={entry.shell} size={14} />
            {entry.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : (
    <Button
      size="xs"
      variant="outline"
      disabled={shellStarting}
      onClick={() => createNewTerminal()}
    >
      <SquareTerminal />
      {shellStarting ? terminalStartingLabel : newTerminalLabel}
    </Button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2">
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
          {sourceTabId ? reusingTerminalLabel : panelTerminalLabel}
        </span>
        {shellMenu}
      </div>
      {ptyId ? (
        <AgentTerminalPreview
          key={ptyId}
          ptyId={ptyId}
          terminalInput={terminalInput}
          answersQueries
          className="h-full min-h-0 flex-1"
          linkSource={{
            worktreeId: request.worktreeId,
            executionHostId: request.hostId,
            tabId: sourceTabId ?? '',
            ptyId
          }}
          onBrowserForeground={focusBrowser}
          onPtyGone={onPtyGone}
          onRequestClose={onRequestClose}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2">
          {session?.status === 'failed' && (
            <p role="alert" className="text-sm text-destructive">
              {terminalFailedLabel}
            </p>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={shellStarting}
            onClick={() => createNewTerminal()}
          >
            <SquareTerminal />
            {shellStarting ? terminalStartingLabel : newTerminalLabel}
          </Button>
        </div>
      )}
    </div>
  )
}
