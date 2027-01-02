import React from 'react'
import {
  PullPolicyRemoteActionNotice,
  isPullPolicyRemoteActionError
} from './pull-policy-error-notice'
import { SourceControlRecoveryNotice } from './recovery-notice'
import type { CommitNoticesProps } from './commit-area-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function CommitNotices(props: CommitNoticesProps): React.JSX.Element {
  const {
    commitError,
    pushRecovery,
    remoteActionError,
    createPrIntentNotice,
    generateError,
    onOpenSourceControlAiSettings
  } = props
  const t = useTranslate()
  return (
    <>
      {commitError && props.commitFailureSummary ? (
        <SourceControlRecoveryNotice
          id="commit-area-error"
          recoveryKind="commit"
          title={t('auto.components.right.sidebar.SourceControl.011f9713fc', 'Commit blocked')}
          detailsTitle={t(
            'auto.components.right.sidebar.SourceControl.a9bf7c171a',
            'Commit Failed'
          )}
          summary={props.commitFailureSummary}
          detailText={commitError}
          hasDetails={props.hasCommitFailureDetails}
          kindLabel={props.commitFailureKindLabel}
          prompt={props.commitFailureRecoveryPrompt}
          worktreeId={props.worktreeId}
          groupId={props.groupId}
          connectionId={props.connectionId}
          repoId={props.repoId}
          launchPlatform={props.launchPlatform}
          sourceControlAiActionsVisible={props.sourceControlAiActionsVisible}
          isLaunching={props.isFixingCommitFailureWithAI}
          recipe={props.fixCommitFailureRecipe}
          onSaveLaunchActionDefault={props.onSaveLaunchActionDefault}
          onOpenSourceControlAiSettings={onOpenSourceControlAiSettings}
          onFixWithAI={props.onFixCommitFailureWithAI}
        />
      ) : null}
      {pushRecovery ? (
        <SourceControlRecoveryNotice
          id="commit-area-push-error"
          recoveryKind="push"
          title={t(
            'auto.components.right.sidebar.SourceControl.pushRecovery.011f9713fc',
            'Push blocked'
          )}
          detailsTitle={t(
            'auto.components.right.sidebar.SourceControl.pushRecovery.a9bf7c171a',
            'Push Failed'
          )}
          summary={pushRecovery.summary}
          detailText={pushRecovery.detailText}
          hasDetails={pushRecovery.hasDetails}
          kindLabel={pushRecovery.kindLabel}
          prompt={pushRecovery.prompt}
          worktreeId={props.worktreeId}
          groupId={props.groupId}
          connectionId={props.connectionId}
          repoId={props.repoId}
          launchPlatform={props.launchPlatform}
          sourceControlAiActionsVisible={props.sourceControlAiActionsVisible}
          isLaunching={props.isFixingPushFailureWithAI}
          recipe={props.fixPushFailureRecipe}
          onSaveLaunchActionDefault={props.onSaveLaunchActionDefault}
          onOpenSourceControlAiSettings={onOpenSourceControlAiSettings}
          onFixWithAI={props.onFixPushFailureWithAI}
        />
      ) : null}
      {remoteActionError && isPullPolicyRemoteActionError(remoteActionError) ? (
        <PullPolicyRemoteActionNotice id="commit-area-remote-error" />
      ) : remoteActionError ? (
        <p
          id="commit-area-remote-error"
          role="alert"
          aria-live="polite"
          className="mt-1 text-[11px] text-destructive"
        >
          {remoteActionError}
        </p>
      ) : null}
      {createPrIntentNotice && (
        <div
          id="commit-area-create-pr-intent"
          role={createPrIntentNotice.tone === 'destructive' ? 'alert' : 'status'}
          aria-live="polite"
          className={cn(
            'mt-1 flex min-w-0 flex-col items-start gap-1 text-[11px]',
            createPrIntentNotice.tone === 'destructive'
              ? 'text-destructive'
              : 'text-muted-foreground'
          )}
        >
          {/* Wrap recovery guidance because truncation can hide the required action in narrow sidebars. */}
          <span className="min-w-0 self-stretch break-words leading-4 [overflow-wrap:anywhere]">
            {createPrIntentNotice.message}
          </span>
          {createPrIntentNotice.action === 'settings' && onOpenSourceControlAiSettings ? (
            <button
              type="button"
              className="text-left font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
              onClick={() => onOpenSourceControlAiSettings()}
            >
              {t(
                'auto.components.right.sidebar.SourceControl.473f18758e',
                'Source Control AI settings'
              )}
            </button>
          ) : null}
        </div>
      )}
      {generateError && (
        <p
          id="commit-area-generate-error"
          role="alert"
          aria-live="polite"
          className="mt-1 text-[11px] text-destructive"
        >
          {generateError}
        </p>
      )}
    </>
  )
}
