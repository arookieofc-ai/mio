import React from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { WorkspaceSetupSection } from '../setup/WorkspaceSetupSection'
import { selectWorkspaceSetupCopy } from '../setup/workspace-setup-section-model'
import {
  getComposerWorkspaceSetupLabels,
  getComposerSetupStartupLabel
} from '../setup/workspace-setup-composer-copy'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES } from '@/lib/text-input/paste/text-control-paste-model'
import {
  measureTextControlPasteByteLength,
  pasteTextIntoTextControl,
  shouldHandleTextControlPaste
} from '@/lib/text-input/paste/text-control-paste'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type { ComposerAdvancedProps } from './new-workspace-composer-card-props'

const LazySparseCheckoutPresetSelect = lazyWithRetry(
  () => import('@/components/sparse/SparseCheckoutPresetSelect'),
  { reloadKey: 'sparse-checkout-preset-select' }
)

const LazyComposerParentWorktreePicker = lazyWithRetry(
  () =>
    import('../branch-selection/ComposerParentWorktreePicker').then((module) => ({
      default: module.ComposerParentWorktreePicker
    })),
  { reloadKey: 'composer-parent-worktree-picker' }
)

type NewWorkspaceComposerAdvancedSectionProps = ComposerAdvancedProps & {
  sparseEditing?: boolean
  onSparseEditingChange: (editing: boolean) => void
  branchNameInputId: string
  showSetupAgentStartupPolicy: boolean
}

export function NewWorkspaceComposerAdvancedSection(
  props: NewWorkspaceComposerAdvancedSectionProps
): React.JSX.Element {
  const {
    advancedOpen,
    smartNameSelection,
    onNameValueChange,
    selectedRepoIsGit,
    branchesEnabled = true,
    branchNameOverride,
    onBranchNameOverrideChange,
    parentWorktreeId = null,
    activeFolderWorkspaceId = null,
    onNoteChange,
    setupControlsEnabled = true,
    setupConfig,
    sparseControlsEnabled = true,
    repoId
  } = props
  const t = useTranslate()
  const hasOpenedAdvanced = useLatchedOpen(advancedOpen)
  const handleNotePaste = React.useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData('text/plain')
    const byteLengthMeasurement = measureTextControlPasteByteLength(text, {
      stopAfterBytes: TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES
    })
    if (
      !byteLengthMeasurement.exceededLimit &&
      !shouldHandleTextControlPaste(text, { measuredByteLength: byteLengthMeasurement.byteLength })
    ) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const textarea = event.currentTarget
    void pasteTextIntoTextControl(textarea, text, {
      source: 'clipboard',
      canContinue: (target) => target.ownerDocument.activeElement === target
    })
      .then((result) => {
        if (result.status === 'rejected' && result.reason === 'too-large') {
          toast.error(
            translate(
              'auto.components.NewWorkspaceComposerCard.notePasteTooLarge',
              'Paste is too large for the note field.'
            )
          )
        }
      })
      .catch(() => {})
  }, [])

  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        advancedOpen && props.sparseEditing ? 'overflow-visible' : 'overflow-hidden',
        !advancedOpen && '!mt-2',
        advancedOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}
      aria-hidden={!advancedOpen}
      inert={!advancedOpen}
    >
      <div className="min-h-0">
        <div
          className={cn(
            'space-y-4 px-1 pt-1 pb-3 transition-[opacity,transform] duration-150 ease-out',
            advancedOpen
              ? 'translate-y-0 opacity-100 delay-200'
              : '-translate-y-1 opacity-0 delay-0'
          )}
        >
          {smartNameSelection ? (
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {t('auto.components.NewWorkspaceComposerCard.2688050e4b', 'Name')}
              </label>
              <input
                type="text"
                value={props.name}
                onChange={(event) => onNameValueChange(event.target.value)}
                placeholder={t(
                  'auto.components.NewWorkspaceComposerCard.0ee17638fe',
                  'Workspace name'
                )}
                className="w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </div>
          ) : null}

          {selectedRepoIsGit &&
          branchesEnabled &&
          !props.canReuseSelectedBranch &&
          (!smartNameSelection || smartNameSelection.kind === 'branch') ? (
            <div className="space-y-1">
              <label
                htmlFor={props.branchNameInputId}
                className="text-xs font-medium text-muted-foreground"
              >
                {t('auto.components.NewWorkspaceComposerCard.branchName', 'Branch name')}
              </label>
              <input
                id={props.branchNameInputId}
                type="text"
                value={branchNameOverride ?? ''}
                onChange={(event) => onBranchNameOverrideChange(event.target.value)}
                placeholder={t(
                  'auto.components.NewWorkspaceComposerCard.branchNamePlaceholder',
                  'feature/my-branch'
                )}
                className="w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </div>
          ) : null}

          {hasOpenedAdvanced &&
          selectedRepoIsGit &&
          branchesEnabled &&
          props.onParentWorktreeIdChange ? (
            <React.Suspense fallback={null}>
              <LazyComposerParentWorktreePicker
                repoId={repoId}
                executionHostId={props.selectedRepoExecutionHostId}
                projectId={props.selectedRepoProjectId}
                value={parentWorktreeId}
                onChange={props.onParentWorktreeIdChange}
                activeFolderWorkspaceId={activeFolderWorkspaceId}
                disabled={!advancedOpen}
              />
            </React.Suspense>
          ) : null}

          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t('auto.components.NewWorkspaceComposerCard.f8728aa4f9', 'Note')}
            </label>
            <textarea
              value={props.note}
              onChange={(event) => onNoteChange(event.target.value)}
              onPaste={handleNotePaste}
              placeholder={t('auto.components.NewWorkspaceComposerCard.090cfedeb4', 'Write a note')}
              rows={1}
              className="w-full min-w-0 resize-none overflow-y-auto scrollbar-sleek rounded-md border border-input bg-transparent px-3 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [field-sizing:content] max-h-40"
            />
          </div>

          {setupControlsEnabled && setupConfig ? (
            <WorkspaceSetupSection
              setupConfig={setupConfig}
              copy={selectWorkspaceSetupCopy(setupConfig, getComposerWorkspaceSetupLabels(t))}
              requiresExplicitSetupChoice={props.requiresExplicitSetupChoice}
              revealRequest={props.setupChoiceRevealRequest}
              onRevealed={props.onSetupChoiceRevealed}
              resolvedSetupDecision={props.resolvedSetupDecision}
              setupDecision={props.setupDecision}
              onSetupDecisionChange={props.onSetupDecisionChange}
              shouldWaitForSetupCheck={props.shouldWaitForSetupCheck}
              startupPolicy={
                props.showSetupAgentStartupPolicy
                  ? {
                      value: props.setupAgentStartupPolicy,
                      onChange: props.onSetupAgentStartupPolicyChange,
                      label: getComposerSetupStartupLabel(t)
                    }
                  : undefined
              }
            />
          ) : null}

          {hasOpenedAdvanced && sparseControlsEnabled && selectedRepoIsGit ? (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                {t('auto.components.NewWorkspaceComposerCard.d861de981b', 'Sparse checkout')}
              </label>
              <React.Suspense fallback={null}>
                <LazySparseCheckoutPresetSelect
                  key={repoId}
                  repoId={repoId}
                  onEditingChange={props.onSparseEditingChange}
                  presets={props.sparsePresets}
                  selectedPresetId={props.sparseSelectedPresetId}
                  onSelectPreset={props.onSparseSelectPreset}
                  disabled={!props.canUseSparseCheckout}
                />
              </React.Suspense>
              {!props.canUseSparseCheckout ? (
                <p className="text-[11px] text-muted-foreground">
                  {t(
                    'auto.components.NewWorkspaceComposerCard.cbb47ee0dc',
                    'Only available for local Git projects.'
                  )}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
