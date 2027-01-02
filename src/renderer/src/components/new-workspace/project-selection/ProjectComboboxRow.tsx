import React from 'react'
import { FolderOpen } from 'lucide-react'
import { RepoBadgeMark } from '@/components/repo/RepoBadgeLabel'
import { RepoMark } from '@/components/repo/RepoMark'
import { cn } from '@/lib/class-names'
import type { NewWorkspaceProjectOption } from '@/lib/workspace/creation/new-workspace-project-options'
import { splitPathHeadForElision } from '@/lib/path-display/path-head-elision'
import { translateProjectOptionDetail } from './project-combobox-localized-copy'
import { TextTooltip } from '@/components/ui/tooltip'

/** Identity mark shared by the field and every row, so a project reads the same in both. */
export function ProjectOptionMark({
  option
}: {
  option: NewWorkspaceProjectOption
}): React.JSX.Element {
  if (option.kind === 'project-group') {
    return <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
  }
  return option.repo ? <RepoMark repo={option.repo} /> : <RepoBadgeMark color={option.badgeColor} />
}

export function MatchedText({
  text,
  hits,
  className
}: {
  text: string
  hits: readonly number[]
  className?: string
}): React.JSX.Element {
  const marks = new Set(hits)
  if (marks.size === 0) {
    return <span className={cn('min-w-0 truncate', className)}>{text}</span>
  }
  // Translate UTF-16 offsets while rendering code points so astral glyphs do not shift marks.
  let codeUnit = 0
  return (
    <span className={cn('min-w-0 truncate', className)}>
      {[...text].map((char) => {
        const index = codeUnit
        codeUnit += char.length
        return marks.has(index) ? (
          <mark
            key={`${index}-${char}`}
            className="bg-transparent p-0 font-semibold text-foreground underline decoration-ring underline-offset-2"
          >
            {char}
          </mark>
        ) : (
          char
        )
      })}
    </span>
  )
}

/** Keep the final two path segments when narrowing so sibling projects remain distinguishable. */
export function ProjectOptionDetail({
  detail,
  hits,
  className
}: {
  detail: string
  hits?: readonly number[]
  className?: string
}): React.JSX.Element {
  const displayDetail = translateProjectOptionDetail(detail)
  const displayHits = displayDetail === detail ? hits : undefined
  const ranges = displayHits?.map((index) => ({ start: index, end: index + 1 }))
  const split = splitPathHeadForElision(displayDetail, ranges)
  if (!split) {
    return (
      <TextTooltip text={displayDetail}>
        <span className={cn('min-w-0 truncate', className)}>
          {displayHits ? <MatchedText text={displayDetail} hits={displayHits} /> : displayDetail}
        </span>
      </TextTooltip>
    )
  }
  return (
    <TextTooltip text={displayDetail}>
      <span className={cn('flex min-w-0 items-baseline overflow-hidden', className)}>
        <span className="min-w-0 shrink-[999] truncate">{split.head}</span>
        <span className="min-w-0 shrink truncate">
          {split.tailRanges.length > 0 ? (
            <MatchedText text={split.tail} hits={split.tailRanges.map((range) => range.start)} />
          ) : (
            split.tail
          )}
        </span>
      </span>
    </TextTooltip>
  )
}

export function ProjectOptionRow(props: {
  option: NewWorkspaceProjectOption
  nameHits: readonly number[]
  detailHits: readonly number[]
  armed: boolean
  current: boolean
  ambiguous: boolean
  optionId: string | undefined
  onArm: () => void
  onCommit: () => void
}): React.JSX.Element {
  const { option, armed, current } = props
  return (
    <div
      role="option"
      id={props.optionId}
      aria-selected={armed}
      data-armed={armed || undefined}
      data-current={current ? 'true' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={props.onArm}
      onClick={props.onCommit}
      className={cn(
        'flex cursor-default items-start gap-2 rounded-sm px-2 py-1.5 text-sm',
        armed && 'bg-accent text-accent-foreground',
        current && !armed && 'bg-accent/60'
      )}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        <ProjectOptionMark option={option} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <MatchedText
          text={option.displayName}
          hits={props.nameHits}
          className={current ? 'font-medium' : undefined}
        />
        <ProjectOptionDetail
          detail={option.detail}
          hits={props.detailHits}
          className={cn(
            'text-xs',
            props.ambiguous ? 'text-foreground/80' : 'text-muted-foreground'
          )}
        />
      </span>
    </div>
  )
}
