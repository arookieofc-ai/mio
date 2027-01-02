import React from 'react'
import { useComposedRefs } from 'radix-ui/internal'
import {
  EMPTY_WORKSPACE_ATTACHMENTS,
  getReadonlyWorkspaceAttachments
} from '../../../../../../shared/workspace-attachments/workspace-attachments'
import { WorktreeCardDetailsHover } from './WorktreeCardMeta'
import { WorktreeCardMetaBadges } from '../metadata/WorktreeCardMetaBadges'
import { WorktreeCardPortsDetails, WorktreeCardPortsTrigger } from './WorktreeCardPorts'
import type { WorktreeCardController } from '../controller/use-worktree-card-controller'
import { WorktreeCardLineActivity } from './worktree-card-line-activity'

/** Ports and linked-item badges; the new card style leaves the review to the status lane.
 *  Why an element, not a component: hover triggers merge their props onto this exact div. */
export function renderWorktreeCardIndicators(
  card: WorktreeCardController
): React.ReactElement | null {
  const { worktree, hasDetails, showPR, showIssue, reviewInStatusLane, compactLine } = card
  // A bot's worker line has no room for ports or branch/PR marks; its hover card lists them.
  const hasPorts = card.hasPorts && !compactLine
  if (!hasDetails && !hasPorts) {
    return null
  }
  const allReferenceItems = getReadonlyWorkspaceAttachments(worktree)
  let referenceItems: readonly (typeof allReferenceItems)[number][] = EMPTY_WORKSPACE_ATTACHMENTS
  if (allReferenceItems.length > 0) {
    let reviewCount = 0
    for (let i = 0; i < allReferenceItems.length; i += 1) {
      if (allReferenceItems[i].type !== 'issue') {
        reviewCount += 1
      }
    }
    const showReviewsInBadges = showPR && !compactLine && (!reviewInStatusLane || reviewCount > 1)
    referenceItems = allReferenceItems.filter((item) =>
      item.type !== 'issue'
        ? showReviewsInBadges
        : item.provider === 'linear'
          ? card.showLinearIssue
          : item.provider === 'jira'
            ? card.showJiraIssue
            : showIssue
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      {hasPorts && <WorktreeCardPortsTrigger ports={card.workspacePorts} />}
      {hasDetails && (
        <WorktreeCardMetaBadges
          linkedItemCount={allReferenceItems.length}
          referenceItems={referenceItems}
          referenceDetails={card.referenceDetails}
          issue={card.metaIssue}
          linearIssue={card.metaLinearIssue}
          jiraIssue={card.metaJiraIssue}
          review={reviewInStatusLane || compactLine ? null : card.metaReview}
          comment={card.metaComment}
          automationProvenance={card.metaAutomationProvenance}
          cliProvenance={card.metaCliProvenance}
          bot={card.metaBot}
          className="ml-0 pr-0"
        />
      )}
    </div>
  )
}

function canUnlink(card: WorktreeCardController): boolean {
  if (card.affiliateListMode) {
    return false
  }
  if (card.canUnlinkReview) {
    return true
  }
  const attachments = getReadonlyWorkspaceAttachments(card.worktree)
  for (let i = 0; i < attachments.length; i += 1) {
    if (attachments[i].type !== 'issue') {
      return true
    }
  }
  return false
}

function cardHoverProps(card: WorktreeCardController, source: 'meta' | 'identity') {
  const { affiliateListMode } = card
  const meta = source === 'meta'
  const issue = meta ? card.metaIssue : card.hoverIssue
  const review = meta ? card.metaReview : card.hoverReview
  const issueUrl = issue && 'url' in issue && issue.url
  return {
    workspace: card.worktree,
    referenceDetails: card.referenceDetails,
    onManageLinks: affiliateListMode ? undefined : card.handleManageLinks,
    issue,
    linearIssue: meta ? card.metaLinearIssue : card.hoverLinearIssue,
    jiraIssue: meta ? card.metaJiraIssue : card.hoverJiraIssue,
    review,
    comment: meta ? card.metaComment : card.hoverComment,
    automationProvenance: card.metaAutomationProvenance,
    cliProvenance: card.metaCliProvenance,
    bot: card.metaBot,
    autoNameFailure: card.autoNameFailure,
    onEditIssue: affiliateListMode ? undefined : card.handleEditIssue,
    onEditComment: affiliateListMode ? undefined : card.handleEditComment,
    onOpenGitHubIssueInMio: issueUrl ? card.handleOpenGitHubIssueInMio : undefined,
    onOpenIssueInBrowser: issueUrl ? card.handleOpenIssueInBrowser : undefined,
    onOpenLinearIssueInMio: card.linearIssue?.url ? card.handleOpenLinearIssueInMio : undefined,
    onOpenReviewInMio: card.repo ? card.handleOpenReviewInMio : undefined,
    onOpenReviewInBrowser: review?.url ? card.handleOpenReviewInBrowser : undefined,
    onOpenAutomation: affiliateListMode ? undefined : card.handleOpenAutomation,
    onOpenAutomationRun: affiliateListMode ? undefined : card.handleOpenAutomationRun,
    onUnlinkReview: canUnlink(card) ? card.handleUnlinkReview : undefined
  }
}

/** The classic card's hover over its meta-row badges. */
export function WorktreeCardMetaDetailsHover({
  card,
  children
}: {
  card: WorktreeCardController
  children: React.ReactElement
}): React.JSX.Element {
  return (
    <WorktreeCardDetailsHover
      {...cardHoverProps(card, 'meta')}
      detailsAfter={card.hasPorts ? <WorktreeCardPortsDetails ports={card.workspacePorts} /> : null}
      hoverControl={card.detailsHoverControl}
    >
      {children}
    </WorktreeCardDetailsHover>
  )
}

/** The hover card over a card's identity (title and meta row). */
export function WorktreeCardIdentityHover({
  card,
  branchName,
  workspaceTitle,
  closed = false,
  children
}: {
  card: WorktreeCardController
  branchName: string | undefined
  workspaceTitle: string | undefined
  /** Drops open requests, e.g. while the title is being renamed, without unmounting the title. */
  closed?: boolean
  children: React.ReactElement<React.RefAttributes<HTMLElement>>
}): React.JSX.Element {
  const { worktree, affiliateListMode, workspacePorts } = card
  const identityRef = React.useRef<HTMLElement>(null)
  const ref = useComposedRefs(children.props.ref, identityRef)
  const hoverControl = card.detailsHoverControl
  return (
    <WorktreeCardDetailsHover
      {...cardHoverProps(card, 'identity')}
      branchName={branchName}
      workspaceTitle={workspaceTitle}
      workspaceTitleRenameDisabled={card.isDeleting || affiliateListMode}
      detailsAfter={
        card.compactLine || workspacePorts.length > 0 ? (
          <>
            {card.compactLine ? (
              <WorktreeCardLineActivity
                worktreeId={worktree.id}
                executionHostId={worktree.hostId ?? 'local'}
                runtimeOwnerEnvironmentId={worktree.runtimeOwnerEnvironmentId}
                workspaceMenuEnabled={!affiliateListMode}
              />
            ) : null}
            {workspacePorts.length > 0 ? <WorktreeCardPortsDetails ports={workspacePorts} /> : null}
          </>
        ) : null
      }
      openDelay={100}
      hoverControl={{
        ...hoverControl,
        handleHoverOpenChange: (open) => {
          if (open && closed) {
            return
          }
          if (
            !open ||
            !identityRef.current?.querySelector(
              '[data-worktree-card-identity-indicator]:hover, [data-worktree-card-identity-indicator]:focus-visible'
            )
          ) {
            hoverControl.handleHoverOpenChange(open)
          }
        }
      }}
      onRenameWorkspaceTitle={affiliateListMode ? undefined : card.handleRenameTitle}
    >
      {React.cloneElement(children, { ref })}
    </WorktreeCardDetailsHover>
  )
}
