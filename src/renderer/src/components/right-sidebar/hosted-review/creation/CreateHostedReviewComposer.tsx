import { useState } from 'react'
import { GitMerge, GitPullRequestArrow, RefreshCw, Sparkles, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import {
  localizedHostedReviewCopy,
  resolveSupportedHostedReviewCopyProvider
} from '@/i18n/hosted-review-localized-copy'
import { useTranslate } from '@/i18n/use-translate'
import {
  hostedReviewProviderSupportsDraft,
  type HostedReviewProvider
} from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  normalizeHostedReviewBaseRef as stripBaseRef,
  normalizeHostedReviewHeadRef
} from '../../../../../../shared/source-control/hosted-review/hosted-review-refs'
import type {
  DropdownActionKind,
  DropdownEntry
} from '../../../../../../shared/source-control/dropdown/source-control-dropdown-item-types'
import { CreateHostedReviewComposerActions } from './CreateHostedReviewComposerActions'
import { CreateHostedReviewComposerFields } from './CreateHostedReviewComposerFields'

export type CreateHostedReviewComposerPrimaryAction = {
  disabled: boolean
  title: string
}

export type CreateHostedReviewComposerProps = Omit<
  React.ComponentProps<typeof CreateHostedReviewComposerFields>,
  | 'copy'
  | 'isGitHub'
  | 'showDraftCheckbox'
  | 'stacked'
  | 'setStacked'
  | 'fieldsLocked'
  | 'generateAction'
  | 'normalizedBase'
  | 'headBranch'
  | 'baseSameAsBranch'
> & {
  imageUploadPending?: boolean
  className?: string
  provider: HostedReviewProvider
  branch: string
  stackedCreationSupported: boolean
  aiGenerationEnabled: boolean
  generateDisabled: boolean
  generateDisabledReason?: string
  isCreating: boolean
  pushBeforeCreate?: boolean
  primaryAction: CreateHostedReviewComposerPrimaryAction
  dropdownItems?: DropdownEntry[]
  onGenerate: () => void
  onCancelGenerate: () => void
  onPrimaryAction: (stacked: boolean) => void
  onDropdownAction?: (kind: DropdownActionKind) => void
}

export function CreateHostedReviewComposer({
  imageUploadPending,
  className,
  provider,
  branch,
  stackedCreationSupported,
  stackParentReview,
  aiGenerationEnabled,
  generateDisabled,
  generateDisabledReason,
  isCreating,
  pushBeforeCreate = false,
  primaryAction,
  dropdownItems,
  onGenerate,
  onCancelGenerate,
  onPrimaryAction,
  onDropdownAction,
  ...fields
}: CreateHostedReviewComposerProps): React.JSX.Element {
  const { base, title, draft, setDraft, generating } = fields
  const t = useTranslate()
  const copy = localizedHostedReviewCopy(resolveSupportedHostedReviewCopyProvider(provider), t)
  const isGitHub = provider === 'github'
  // Providers without draft reviews must not carry a stale draft flag into submit.
  const supportsDraft = hostedReviewProviderSupportsDraft(provider)
  const effectiveDraft = supportsDraft && draft
  const ReviewIcon = provider === 'gitlab' ? GitMerge : GitPullRequestArrow
  const stackedModeAvailable = isGitHub && stackedCreationSupported
  const normalizedBase = stripBaseRef(base)
  const stackSelectionKey = stackParentReview
    ? `${normalizedBase}:${stackParentReview.number}`
    : null
  const [stackSelection, setStackSelection] = useState({ key: '', enabled: false })
  const effectiveStacked =
    stackedModeAvailable &&
    stackSelectionKey !== null &&
    stackSelection.key === stackSelectionKey &&
    stackSelection.enabled
  const setStacked = (enabled: boolean): void => {
    setStackSelection({ key: stackSelectionKey ?? '', enabled })
  }
  const strippedBranch = stripBaseRef(branch)
  const headBranch = isGitHub ? normalizeHostedReviewHeadRef(branch) : strippedBranch
  const baseSameAsBranch =
    normalizedBase !== '' && normalizedBase.toLowerCase() === strippedBranch.toLowerCase()
  const missingHead = isGitHub && headBranch === ''
  const createDisabled =
    imageUploadPending ||
    primaryAction.disabled ||
    isCreating ||
    generating ||
    title.trim().length === 0 ||
    normalizedBase.length === 0 ||
    baseSameAsBranch ||
    missingHead
  // Explain disabled submission instead of leaving a silent gray button.
  let createDisabledReason: string | undefined
  if (generating) {
    createDisabledReason = t(
      'auto.components.right.sidebar.SourceControl.318e2a7f88',
      'Wait for AI generation to finish.'
    )
  } else if (title.trim().length === 0) {
    createDisabledReason = t(
      'auto.components.right.sidebar.SourceControl.f3a8b2c1d0e5',
      'Enter a {{value0}} title.',
      { value0: copy.reviewLabel }
    )
  } else if (normalizedBase.length === 0) {
    createDisabledReason = t(
      'auto.components.right.sidebar.SourceControl.f76307c1f7',
      'Choose a base branch.'
    )
  } else if (baseSameAsBranch) {
    createDisabledReason = t(
      'auto.components.right.sidebar.SourceControl.4f76c0a9de',
      'Base branch must differ from the head branch.'
    )
  } else if (missingHead) {
    createDisabledReason = t(
      'auto.components.right.sidebar.source.control.dropdown.items.blockedCheckOutBranchFirst',
      'Check out a branch first'
    )
  }

  // Lock fields during generation to preserve the untouched revisions required for safe hydration.
  const fieldsLocked = generating
  const generateDetailsLabel = t(
    'auto.components.right.sidebar.SourceControl.02d8c04339',
    'Generate {{value0}} details with AI',
    { value0: copy.reviewLabel }
  )
  const stopGeneratingDetailsLabel = t(
    'auto.components.right.sidebar.SourceControl.b355e740b2',
    'Stop generating {{value0}} details',
    { value0: copy.reviewLabel }
  )
  const generateTooltipLabel = generating
    ? stopGeneratingDetailsLabel
    : (generateDisabledReason ?? generateDetailsLabel)
  const generateButton = generating ? (
    <Button
      type="button"
      variant="outline"
      size="xs"
      onClick={() => onCancelGenerate()}
      aria-label={stopGeneratingDetailsLabel}
    >
      <RefreshCw className="size-3 animate-spin" />
      <span>{t('auto.components.right.sidebar.SourceControl.e868cec4e1', 'Generating…')}</span>
      <Square className="size-2.5 fill-current" />
    </Button>
  ) : (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={generateDisabled}
      onClick={() => onGenerate()}
      aria-label={generateDetailsLabel}
    >
      <Sparkles className="size-3" />
      {t('auto.components.right.sidebar.SourceControl.aee92f8684', 'Generate')}
    </Button>
  )
  const generateAction = aiGenerationEnabled ? (
    <Tooltip>
      {!generating && generateDisabled ? (
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0 cursor-not-allowed">{generateButton}</span>
        </TooltipTrigger>
      ) : (
        <TooltipTrigger asChild>{generateButton}</TooltipTrigger>
      )}
      <TooltipContent side="left" sideOffset={6}>
        {generateTooltipLabel}
      </TooltipContent>
    </Tooltip>
  ) : null
  return (
    <div className={cn('px-3 pb-2', className)}>
      <div className="space-y-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <ReviewIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium text-foreground">
              {t('auto.components.right.sidebar.SourceControl.e1970d327d', 'New {{value0}}', {
                value0: copy.reviewLabel
              })}
            </span>
          </div>
          {isGitHub ? null : generateAction}
        </div>

        <CreateHostedReviewComposerFields
          {...fields}
          copy={copy}
          isGitHub={isGitHub}
          showDraftCheckbox={supportsDraft && !isGitHub}
          stacked={effectiveStacked}
          setStacked={setStacked}
          stackParentReview={stackedModeAvailable ? stackParentReview : null}
          fieldsLocked={fieldsLocked}
          generateAction={isGitHub ? generateAction : null}
          normalizedBase={normalizedBase}
          headBranch={headBranch}
          baseSameAsBranch={baseSameAsBranch}
        />

        <CreateHostedReviewComposerActions
          copy={copy}
          isGitHub={isGitHub}
          reviewIcon={ReviewIcon}
          draft={effectiveDraft}
          setDraft={setDraft}
          createModeLocked={fieldsLocked || isCreating}
          stacked={effectiveStacked}
          isCreating={isCreating}
          pushBeforeCreate={pushBeforeCreate}
          disabled={createDisabled}
          actionTitle={createDisabledReason ?? primaryAction.title}
          dropdownItems={dropdownItems}
          onCreate={() => onPrimaryAction(effectiveStacked)}
          onDropdownAction={onDropdownAction}
        />
      </div>
    </div>
  )
}
