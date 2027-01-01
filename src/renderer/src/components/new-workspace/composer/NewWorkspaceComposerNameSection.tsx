import React from 'react'
import { AlertTriangle } from 'lucide-react'
import SmartWorkspaceNameField from '@/components/new-workspace/SmartWorkspaceNameField'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { shouldShowComposerBaseRefPicker } from '../branch-selection/base-ref-picker-visibility'
import { ComposerBaseRefPicker } from '../branch-selection/ComposerBaseRefPicker'
import { ComposerBranchChoice } from '../branch-selection/ComposerBranchChoice'
import type { ComposerNameProps } from './new-workspace-composer-card-props'

type NewWorkspaceComposerNameSectionProps = ComposerNameProps & {
  onNamePlainEnter: () => void
}

export function NewWorkspaceComposerNameSection(
  props: NewWorkspaceComposerNameSectionProps
): React.JSX.Element {
  const {
    smartNameSelection,
    selectedRepoIsGit,
    branchesEnabled = true,
    repoBackedSourcesDisabled = false,
    allowSmartNameAddProject = true,
    smartNameRepoSwitchTarget = 'project',
    smartNameMode,
    canReuseSelectedBranch,
    reuseEligibleBranch,
    onBaseBranchChange
  } = props
  const t = useTranslate()
  const showBaseRefPicker =
    Boolean(onBaseBranchChange) &&
    shouldShowComposerBaseRefPicker({
      selectedRepoIsGit,
      branchesEnabled,
      smartNameMode: smartNameMode ?? 'smart',
      smartNameSelectionKind: smartNameSelection?.kind ?? null
    })
  return (
    <div className="min-w-0 space-y-1" data-contextual-tour-target="workspace-creation-name">
      <div className="flex items-center justify-between gap-2">
        <label className="min-w-0 truncate text-xs font-medium text-muted-foreground">
          {selectedRepoIsGit
            ? t('auto.components.NewWorkspaceComposerCard.ac3748dcda', 'Create From')
            : t('auto.components.NewWorkspaceComposerCard.0ee17638fe', 'Workspace name')}{' '}
          <span className="text-muted-foreground/70">
            {t('auto.components.NewWorkspaceComposerCard.0c5d6a479c', '[Optional]')}
          </span>
        </label>
        {showBaseRefPicker && onBaseBranchChange ? (
          <ComposerBaseRefPicker
            repoId={props.repoId}
            baseBranch={props.baseBranch}
            onBaseBranchChange={onBaseBranchChange}
            resetHint={props.startFromResetHint}
            readOnly={props.selectedRepoRequiresConnection}
          />
        ) : null}
      </div>
      <SmartWorkspaceNameField
        inputRef={props.nameInputRef}
        repos={props.eligibleRepos}
        selectedRepo={props.selectedRepo}
        repoId={props.repoId}
        onRepoChange={props.onRepoChange}
        value={props.name}
        onValueChange={props.onNameValueChange}
        onGitHubItemSelect={props.onSmartGitHubItemSelect}
        onGitLabItemSelect={props.onSmartGitLabItemSelect}
        onBranchSelect={props.onSmartBranchSelect}
        onLinearIssueSelect={props.onSmartLinearIssueSelect}
        onJiraIssueSelect={props.onSmartJiraIssueSelect}
        onOpenJiraSettings={props.onOpenJiraSettings}
        selectedSource={smartNameSelection}
        onClearSelectedSource={props.onClearSmartNameSelection}
        githubSourceContext={props.smartNameGitHubSourceContext}
        jiraSourceContext={props.smartNameJiraSourceContext}
        disabled={props.selectedRepoRequiresConnection}
        disabledPlaceholder={t(
          'auto.components.NewWorkspaceComposerCard.connectProjectFirst',
          'Connect this project first'
        )}
        textOnly={!selectedRepoIsGit}
        branchesEnabled={branchesEnabled}
        repoBackedSourcesDisabled={repoBackedSourcesDisabled}
        repoBackedSearchRepos={props.repoBackedSearchRepos}
        allowCrossRepoProjectAdd={allowSmartNameAddProject}
        crossRepoSwitchTarget={smartNameRepoSwitchTarget}
        onActiveSourceModeChange={props.onSmartNameModeChange}
        onPlainEnter={props.onNamePlainEnter}
      />
      {props.forkPushWarning ? (
        <p className="flex items-start gap-1.5 text-[11px] text-yellow-600 dark:text-yellow-500">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span>{props.forkPushWarning}</span>
        </p>
      ) : null}
      <div
        className={cn(
          'grid overflow-hidden transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
          canReuseSelectedBranch ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        )}
        aria-hidden={!canReuseSelectedBranch}
        inert={!canReuseSelectedBranch}
      >
        <div className="min-h-0">
          <div className="pt-3">
            <ComposerBranchChoice
              existingBranchName={reuseEligibleBranch ?? smartNameSelection?.label}
              reuseSelectedBranch={props.reuseSelectedBranch}
              onReuseSelectedBranchChange={props.onReuseSelectedBranchChange}
              branchNameOverride={props.branchNameOverride}
              onBranchNameOverrideChange={props.onBranchNameOverrideChange}
              onOpenSelectedBranchWorkspace={props.onOpenSelectedBranchWorkspace}
              disabled={!canReuseSelectedBranch}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
