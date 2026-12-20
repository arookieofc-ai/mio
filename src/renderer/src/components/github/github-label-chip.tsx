import React from 'react'
import { cn } from '@/lib/class-names'
import {
  chipStyle,
  colorHex,
  labelChipColors
} from '@/components/github-project/cells/project-cell-chip-colors'
import { normalizeGitHubLabelColor } from '../../../../shared/github/work-items/label-colors'

export function GitHubLabelChip({
  name,
  color,
  className,
  ...props
}: React.ComponentPropsWithRef<'span'> & {
  name: string
  color?: string
}): React.JSX.Element {
  return (
    <span
      {...props}
      className={cn(
        'inline-block rounded-full px-1.5 py-0.5 text-3xs font-medium leading-none text-[var(--github-project-chip-fg-light)] dark:text-[var(--github-project-chip-fg-dark)]',
        className
      )}
      style={chipStyle(labelChipColors(color ?? ''))}
    >
      {name}
    </span>
  )
}

export function GitHubLabelColorDot({
  color,
  className
}: {
  color?: string
  className?: string
}): React.JSX.Element {
  const normalized = normalizeGitHubLabelColor(color)
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-2 shrink-0 rounded-full border border-border',
        !normalized && 'bg-muted-foreground/40',
        className
      )}
      style={normalized ? { backgroundColor: colorHex(normalized) } : undefined}
    />
  )
}
