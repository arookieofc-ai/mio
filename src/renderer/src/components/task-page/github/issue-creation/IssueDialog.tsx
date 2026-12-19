import type { TaskPageComposerActionsModel } from '../../use-task-page-composer-actions'
import { useId } from 'react'
import { getGitHubRuntimeRepoId } from '@/lib/work-items/github/github-source-runtime-context'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import {
  getScreenSubmitModifierLabel,
  isScreenSubmitShortcut
} from '@/lib/keyboard/screen-submit-shortcut'
import { useTranslate } from '@/i18n/use-translate'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { buildGitHubRepoUrl } from '../../../../../../shared/github/repositories/links'
import { isDefaultGitHubHost } from '../../../../../../shared/github/repositories/repository-identity-key'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import IssueSourceSelector from '@/components/github/IssueSourceSelector'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { resolveUserRepoSwitchReset } from '@/components/task-page/task-page-new-issue-draft'
import RepoBadgeLabel from '@/components/repo/RepoBadgeLabel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GitHubMarkdownComposer } from '@/components/github/GitHubMarkdownComposer'
import { useGitHubImagePending } from '@/components/github/use-github-image-uploads'
import { GitHubIssueLabelSelector, GitHubIssueAssigneeSelector } from './IssueSelectors'
import { Button } from '@/components/ui/button'
import { ButtonKeyHint } from '@/components/ui/ButtonKeyHint'
import { ExternalLink, LoaderCircle } from 'lucide-react'

export function TaskPageGitHubIssueDialog({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const {
    setIssueSourcePreference,
    selectedRepos,
    githubSourceDisplayState,
    newIssueOpen,
    setNewIssueOpen,
    newIssueTitle,
    setNewIssueTitle,
    newIssueBody,
    setNewIssueBody,
    newIssueLabels,
    setNewIssueLabels,
    newIssueAssignees,
    setNewIssueAssignees,
    newIssueSubmitting,
    setNewIssueRepoId,
    newIssueTargetRepo,
    newIssueRuntimeTarget,
    newIssueSourceContext,
    newIssueRepoLabels,
    newIssueRepoAssignees,
    handleCreateNewIssue
  } = model
  const projectId = useId()
  const titleId = useId()
  const upload = useGitHubImagePending()
  // Why: source display rows follow selectedRepos order, including rows that share an ID.
  const sources = newIssueTargetRepo
    ? githubSourceDisplayState[selectedRepos.indexOf(newIssueTargetRepo)]?.sources
    : null
  const issueSource = sources?.issues
  const issueRepoUrl = buildGitHubRepoUrl(issueSource)
  const target = issueSource
    ? `${isDefaultGitHubHost(issueSource.host) ? '' : `${issueSource.host}/`}${issueSource.owner}/${issueSource.repo}`
    : newIssueTargetRepo?.displayName
  const submitModifier = getScreenSubmitModifierLabel()
  const submit = () => {
    if (!upload.pendingRef.current) {
      void handleCreateNewIssue()
    }
  }
  return (
    <Dialog
      open={newIssueOpen}
      onOpenChange={(open) => {
        if (!newIssueSubmitting) {
          setNewIssueOpen(open)
        }
      }}
    >
      <DialogContent
        scrollable
        className="sm:max-w-2xl"
        onKeyDown={(event) => {
          if (
            !event.defaultPrevented &&
            !(event.target instanceof HTMLAnchorElement) &&
            isScreenSubmitShortcut(event)
          ) {
            event.preventDefault()
            submit()
          }
        }}
      >
        <DialogHeader className="me-6 text-left">
          <DialogTitle>{t('auto.components.TaskPage.d3d0998b7d', 'New GitHub issue')}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {target
              ? t('auto.components.TaskPage.filingInTarget', 'Filing in {{target}}', { target })
              : t('auto.components.TaskPage.filingInThisRepository', 'Filing in this repository')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {selectedRepos.length > 1 ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor={projectId} variant="settings">
                {t('auto.components.TaskPage.00022ec0ba', 'Project')}
              </Label>
              <Select
                value={newIssueTargetRepo?.id}
                onValueChange={(v) => {
                  // Why: repo-scoped labels/assignees can't survive a real repo switch, so clear them here (restore never routes through this handler).
                  setNewIssueRepoId(v)
                  const reset = resolveUserRepoSwitchReset()
                  setNewIssueLabels(reset.labels)
                  setNewIssueAssignees(reset.assignees)
                }}
                disabled={newIssueSubmitting}
              >
                <SelectTrigger id={projectId} className="max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selectedRepos.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      <RepoBadgeLabel name={r.displayName} color={r.badgeColor} repo={r} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 empty:hidden">
            {newIssueTargetRepo ? (
              <IssueSourceSelector
                preference={newIssueTargetRepo.issueSourcePreference}
                origin={sources?.originCandidate ?? null}
                upstream={sources?.upstreamCandidate ?? null}
                disabled={newIssueSubmitting}
                suppressTooltip
                onChange={(next) => {
                  void setIssueSourcePreference(
                    newIssueTargetRepo.id,
                    newIssueTargetRepo.path,
                    next,
                    getRepoExecutionHostId(newIssueTargetRepo)
                  )
                }}
              />
            ) : null}
            {issueRepoUrl && !newIssueSubmitting ? (
              <Button
                asChild
                variant="link-underlined"
                size="inlineText"
                className="min-h-6 max-w-full whitespace-normal text-left"
              >
                <a
                  href={`${issueRepoUrl}/issues/new/choose`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={openAppHttpLinkFromAnchor}
                >
                  {t(
                    'auto.components.TaskPage.chooseGitHubIssueTemplate',
                    'Choose a template on GitHub'
                  )}
                  <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={titleId} variant="dialog-field">
              {t('auto.components.TaskPage.16cba35bee', 'Title')}
            </Label>
            <Input
              id={titleId}
              autoFocus
              required
              value={newIssueTitle}
              onChange={(e) => setNewIssueTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={t('auto.components.TaskPage.578f730c16', 'Short summary')}
              disabled={newIssueSubmitting}
            />
          </div>
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium">
              {t('auto.components.TaskPage.7f3f7b4c18', 'Description (optional, markdown)')}
            </legend>
            <GitHubMarkdownComposer
              key={newIssueTargetRepo?.id}
              imageUploadAddress={
                newIssueTargetRepo
                  ? {
                      runtime: newIssueRuntimeTarget ?? { kind: 'local' },
                      target: {
                        kind: 'repo',
                        repo: getGitHubRuntimeRepoId(newIssueSourceContext, newIssueTargetRepo.id),
                        source: 'issue'
                      }
                    }
                  : undefined
              }
              onImageUploadPendingChange={upload.onPending}
              value={newIssueBody}
              onChange={setNewIssueBody}
              placeholder={t('auto.components.TaskPage.34d97ca682', "What's going on?")}
              disabled={newIssueSubmitting}
              minHeightClassName="min-h-40"
              onSubmitShortcut={submit}
            />
          </fieldset>
          <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <GitHubIssueAssigneeSelector
              assignees={newIssueRepoAssignees.data}
              selectedAssignees={newIssueAssignees}
              loading={newIssueRepoAssignees.loading}
              error={newIssueRepoAssignees.error}
              disabled={newIssueSubmitting || !newIssueTargetRepo}
              onChange={setNewIssueAssignees}
            />
            <GitHubIssueLabelSelector
              labels={newIssueRepoLabels.data}
              labelColors={newIssueRepoLabels.labelColors}
              selectedLabels={newIssueLabels}
              loading={newIssueRepoLabels.loading}
              error={newIssueRepoLabels.error}
              disabled={newIssueSubmitting || !newIssueTargetRepo}
              onChange={setNewIssueLabels}
            />
          </div>
        </div>
        <DialogFooter className="flex-row flex-wrap justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setNewIssueOpen(false)}
            disabled={newIssueSubmitting}
          >
            {t('auto.components.TaskPage.ff69a30681', 'Cancel')}
          </Button>
          <Button
            type="button"
            aria-keyshortcuts={submitModifier === '⌘' ? 'Meta+Enter' : 'Control+Enter'}
            onClick={submit}
            disabled={
              !newIssueTargetRepo || !newIssueTitle.trim() || newIssueSubmitting || upload.pending
            }
          >
            {newIssueSubmitting ? (
              <>
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                {t('auto.components.TaskPage.8ff6fdc368', 'Creating…')}
              </>
            ) : (
              <>
                {t('auto.components.TaskPage.e15ba2d2eb', 'Create issue')}
                <ButtonKeyHint modifierLabel={submitModifier} />
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
