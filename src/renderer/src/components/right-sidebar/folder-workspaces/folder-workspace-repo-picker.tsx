import { useMemo } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { SourceControlScope } from '../source-control/panel/worktree-scope'
import { attachedWorktreeOwnerKey } from './folder-workspace-attached-worktrees'

type FolderWorkspaceRepoPickerProps = {
  owners: readonly SourceControlScope[]
  selected: SourceControlScope
  pick: (ownerKey: string) => void
}

export function FolderWorkspaceRepoPicker({
  owners,
  selected,
  pick
}: FolderWorkspaceRepoPickerProps) {
  const t = useTranslate()
  const detailByOwner = useMemo(() => {
    const names = new Map<string, number>()
    const pairs = new Map<string, number>()
    for (const owner of owners) {
      const name = owner.repo.displayName
      const pair = `${name}\0${owner.worktree.displayName}`
      names.set(name, (names.get(name) ?? 0) + 1)
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
    }
    const details = new Map<SourceControlScope, string>()
    for (const owner of owners) {
      const name = owner.repo.displayName
      if (names.get(name) === 1) {
        continue
      }
      const worktree = owner.worktree
      const unique = pairs.get(`${name}\0${worktree.displayName}`) === 1
      details.set(owner, unique ? worktree.displayName : worktree.path)
    }
    return details
  }, [owners])
  const detail = detailByOwner.get(selected)
  const selectedLabel = detail
    ? `${selected.repo.displayName} · ${detail}`
    : selected.repo.displayName
  return (
    <div className="flex min-w-0 items-center border-b border-border/60 px-3 py-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="min-w-0 max-w-full shrink"
            title={selected.worktree.path}
            aria-label={`${t('sourceControl.multiRepo.selectRepo', 'Select repository')}, ${selectedLabel}`}
          >
            <span className="min-w-0 truncate">{selectedLabel}</span>
            <ChevronDown className="size-3 shrink-0 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56 max-w-[calc(100vw-1rem)]">
          {owners.map((owner) => (
            <DropdownMenuItem
              key={attachedWorktreeOwnerKey(owner)}
              title={owner.worktree.path}
              onSelect={() => pick(attachedWorktreeOwnerKey(owner))}
            >
              <Check
                className={cn(
                  'size-3.5 shrink-0',
                  owner === selected ? 'opacity-100' : 'opacity-0'
                )}
              />
              <span className="min-w-0 flex-1 truncate">{owner.repo.displayName}</span>
              {detailByOwner.has(owner) ? (
                <span className="max-w-[60%] shrink-0 truncate text-2xs text-muted-foreground">
                  {detailByOwner.get(owner)}
                </span>
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
