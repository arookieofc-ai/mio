import React from 'react'
import { createPortal } from 'react-dom'
import type { GitBranchCompareSummary } from '../../../../../../shared/git/diff/git-diff-compare-types'
import type { GitBranchLineTotal } from '../../../../../../shared/git/status/git-status-types'
import type { SourceControlViewMode } from '../../../../../../shared/ui-chrome/ui-chrome-types'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { PrimaryAction } from '../review/source-control-primary-action-types'
import type { WorktreeGitIdentityDisplay } from '../../../../../../shared/worktree/row-display/git-identity-display'
import {
  HostedReviewToolbarLink,
  CreatePrHeaderButton,
  SuppressedGitHubPRToolbar
} from './header-review-actions'
import { SourceControlBranchContextRow } from './branch-context-row'
import {
  SourceControlHeaderOverflowMenu,
  type SourceControlPanelActions
} from './header-overflow-menu'
import { useSourceControlHeaderActionsSlot } from './header-actions-slot'
import { useSourceControlScope } from './worktree-scope'
import {
  SourceControlFilterRow,
  SourceControlFilterToggle,
  type SourceControlFileFilterProps
} from './file-filter-controls'

type SourceControlHeaderToolbarProps = SourceControlFileFilterProps & {
  visibleCreatePrHeaderAction: PrimaryAction | null
  hostedReview: HostedReviewInfo | null
  isCreatePrIntentInFlight: boolean
  isCreatingPr: boolean
  onCreatePrHeaderClick: () => void
  onOpenHostedReviewInChecks: () => void
  suppressedGitHubPRNumber: number | null
  onRelinkSuppressedGitHubPR: () => void
  panelActions: SourceControlPanelActions
  onRefreshBranchCompare: () => void
  branchSummary: GitBranchCompareSummary | null
  compareBaseRef: string | null
  headControl?: React.ReactNode
  headDisplay?: WorktreeGitIdentityDisplay | null
  branchLineTotal?: GitBranchLineTotal | null
  operationRow?: React.ReactNode
  /** Labeled Git Graph button; null where the context has no Git history (folders). */
  graphControl?: React.ReactNode
  /** The file-list header carries filter, Graph and overflow, so the panel header has no tool row. */
  toolsInFileListHeader: boolean
}

export function SourceControlHeaderToolbar(
  props: SourceControlHeaderToolbarProps
): React.JSX.Element | null {
  const {
    filterQuery,
    filterExpanded,
    onFilterQueryChange,
    onFilterExpandedChange,
    suppressedGitHubPRNumber,
    headDisplay = null
  } = props
  const embedded = useSourceControlScope() !== null
  const actionsSlot = useSourceControlHeaderActionsSlot()
  const filterProps = { filterQuery, filterExpanded, onFilterQueryChange, onFilterExpandedChange }

  const reviewControl = props.hostedReview ? (
    <HostedReviewToolbarLink
      review={props.hostedReview}
      onOpenHostedReviewInChecks={props.onOpenHostedReviewInChecks}
    />
  ) : suppressedGitHubPRNumber !== null ? (
    <SuppressedGitHubPRToolbar
      number={suppressedGitHubPRNumber}
      onRelink={props.onRelinkSuppressedGitHubPR}
    />
  ) : props.visibleCreatePrHeaderAction ? (
    <CreatePrHeaderButton
      action={props.visibleCreatePrHeaderAction}
      isCreatePrIntentInFlight={props.isCreatePrIntentInFlight}
      isCreatingPr={props.isCreatingPr}
      onClick={props.onCreatePrHeaderClick}
    />
  ) : null

  const branchContext = (
    <SourceControlBranchContextRow
      summary={props.branchSummary}
      compareBaseRef={props.compareBaseRef}
      headDisplay={headDisplay}
      headControl={props.headControl}
      branchLineTotal={props.branchLineTotal}
      reviewControl={reviewControl}
      operationRow={props.operationRow}
      onRetry={props.onRefreshBranchCompare}
    />
  )

  if (embedded) {
    // The card header owns filter, Graph and overflow; the panel keeps the filter row and branch rows.
    return (
      <>
        {actionsSlot
          ? createPortal(
              <>
                {props.graphControl}
                <SourceControlFilterToggle {...filterProps} embedded />
                <SourceControlHeaderOverflowMenu panelActions={props.panelActions} />
              </>,
              actionsSlot
            )
          : null}
        <SourceControlHeaderBlock>
          {filterExpanded ? (
            <div className="mb-1.5 flex min-w-0 items-center gap-1.5 border-b border-border pb-1.5">
              <SourceControlFilterRow {...filterProps} />
            </div>
          ) : null}
          {branchContext}
        </SourceControlHeaderBlock>
      </>
    )
  }

  if (props.toolsInFileListHeader) {
    return <SourceControlHeaderBlock>{branchContext}</SourceControlHeaderBlock>
  }

  // Folders without Git history have no file-list header, so their tools keep a header row.
  return (
    <div className="border-b border-border px-3 pt-1.5 pb-1">
      <div
        className="flex min-w-0 items-center gap-1"
        data-filter-expanded={filterExpanded ? 'true' : 'false'}
      >
        {filterExpanded ? (
          <SourceControlFilterRow {...filterProps} />
        ) : (
          <>
            <span className="min-w-0 flex-1" aria-hidden="true" />
            {props.graphControl}
            <SourceControlFilterToggle {...filterProps} embedded={false} />
            <SourceControlHeaderOverflowMenu panelActions={props.panelActions} />
          </>
        )}
      </div>
      {branchContext}
    </div>
  )
}

/** Renders its block only when a child has content, so an empty header leaves no padded strip. */
function SourceControlHeaderBlock({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-col px-3 py-1 empty:hidden" data-testid="source-control-header">
      {children}
    </div>
  )
}

export function shouldShowSourceControlCompareUnavailableCard(
  summary: GitBranchCompareSummary | null | undefined,
  hasUncommittedEntries: boolean,
  hasBranchEntries: boolean,
  hasFilter: boolean
): boolean {
  if (!summary || summary.status === 'loading' || summary.status === 'ready' || hasFilter) {
    return false
  }
  return !hasUncommittedEntries && !hasBranchEntries
}

export function getNextSourceControlViewMode(mode: SourceControlViewMode): SourceControlViewMode {
  return mode === 'list' ? 'tree' : 'list'
}
