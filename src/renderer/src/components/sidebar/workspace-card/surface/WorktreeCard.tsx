import React from 'react'

import { WorktreeCardSurface } from './worktree-card-surface'
import type { WorktreeCardProps } from '../controller/worktree-card-model'
import { useWorktreeCardController } from '../controller/use-worktree-card-controller'

import '../controller/worktree-card-model'

const WorktreeCard = React.memo(function WorktreeCard({
  isCurrentWorktree: _isCurrentWorktree,
  isActive,
  isActiveSurface = isActive,
  activeSurfaceVariant = 'primary',
  isMultiSelected = false,
  revealHighlight = false,
  revealHighlightTone = 'default',
  nativeDragEnabled = true,
  compactLine = false,
  inPinnedSection = false,
  contentIndent = 0,
  flushSurface = false,
  lineageChildCount = 0,
  lineageCollapsed = false,
  isLineageDropTarget = false,
  affiliateListMode = false,
  statusPrDisplay = null,
  ...props
}: WorktreeCardProps): React.JSX.Element {
  const card = useWorktreeCardController({
    ...props,
    isActive,
    isActiveSurface,
    activeSurfaceVariant,
    isMultiSelected,
    revealHighlight,
    revealHighlightTone,
    nativeDragEnabled,
    compactLine,
    inPinnedSection,
    contentIndent,
    flushSurface,
    lineageChildCount,
    lineageCollapsed,
    isLineageDropTarget,
    affiliateListMode,
    statusPrDisplay
  })

  return <WorktreeCardSurface card={card} />
})

export default WorktreeCard
