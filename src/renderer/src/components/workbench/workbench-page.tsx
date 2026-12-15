import { useWorkflowTarget } from './use-workflow-target'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowUp, FileCode2, FolderOpen, Plus, RotateCcw, Square, Workflow } from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { useAppStore } from '@/store/index'
import {
  readNativeChatDraftCache,
  writeNativeChatDraftCache
} from '../native-chat/drafts/native-chat-draft-views'
import { NativeChatPromptEditor } from '../native-chat/composer/editor/NativeChatPromptEditor'
import type { NativeChatComposerInput } from '../native-chat/composer/editor/native-chat-composer-input'
import { NativeChatComposerPrimaryButton } from '../native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { AgentLaunchPicker } from '../agent/AgentLaunchPicker'
import { useAgentMenuObservation } from '../agent/launch-menu/use-new-tab-agent-menu-rows'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { WorkbenchWorkflowMap } from './WorkbenchWorkflowMap'
import { WorkflowEmptyState } from './WorkflowEmptyState'
import { WorkflowNodeConfigStrip } from './workflow-node-config-strip'
import { WorkflowRunProgressCard } from './workflow-run-progress-card'
import { WorkflowYamlGuidePopover } from './WorkflowYamlGuidePopover'
import { WorkflowTargetFolderPicker } from './WorkflowTargetFolderPicker'
import { WorkbenchIssueWorkflow } from './WorkbenchIssueWorkflow'
import { HarnessPolicyPopover } from './HarnessPolicyPopover'
import { IntentLedgerPopover } from './IntentLedgerPopover'
import { FactoryHealthPopover } from './FactoryHealthPopover'
import { useWorkbenchHarnessPolicy } from './use-workbench-harness-policy'
import { useProjectWorkflowStart } from './use-project-workflow-start'
import { useWorkflowRunner } from './use-workflow-runner'
import { useWorkflowCatalog } from './use-workflow-catalog'
import { openWorkbenchYamlGuide } from './workflow-yaml-io'
import {
  resolveNodeLabel,
  resolvePresetLabel,
  type WorkflowNodeDef,
  type WorkflowPreset
} from './workflow-presets'

const NO_IMAGES: readonly string[] = []

export default function WorkbenchPage(): React.JSX.Element {
  const target = useWorkflowTarget()
  return <WorkflowProjectPage key={target.scopeKey} {...target} />
}

function WorkflowProjectPage({
  activeWorktree,
  selectedRepo,
  selectedFolder,
  rootPath,
  connectionId,
  setTarget,
  scopeKey,
  host
}: ReturnType<typeof useWorkflowTarget>): React.JSX.Element {
  const t = useTranslate()
  const [selectedAgent, setSelectedAgent] = useState<AgentPickerEntry['agent'] | null>('claude')
  const [agentDraft, setAgentDraft] = useState<AgentPickerDraft | undefined>(undefined)
  const draftKey = `workbench-workflow-prompt:${scopeKey}`
  const [requirement, setRequirement] = useState(() => readNativeChatDraftCache(draftKey))
  const [composerResetKey, setComposerResetKey] = useState(0)
  const composerInputRef = useRef<NativeChatComposerInput | null>(null)
  const composingRef = useRef(false)

  const getPresetLabel = useCallback((p: WorkflowPreset) => resolvePresetLabel(p, t), [t])
  const getNodeLabel = useCallback((n: WorkflowNodeDef) => resolveNodeLabel(n, t), [t])

  const harness = useWorkbenchHarnessPolicy({
    rootPath,
    connectionId,
    activeWorktreeId: activeWorktree?.id
  })
  const runner = useWorkflowRunner(getNodeLabel, harness.harnessPolicy, {
    repo: selectedRepo,
    folder: selectedFolder,
    dirPath: rootPath,
    scopeKey,
    host
  })
  const { activeRun } = runner
  const agentObservation = useAgentMenuObservation(
    activeWorktree?.id ?? null,
    true,
    selectedRepo?.connectionId
      ? { kind: 'ssh', connectionId: selectedRepo.connectionId }
      : { kind: 'local', worktreeId: activeWorktree?.id }
  )

  const catalog = useWorkflowCatalog({
    host,
    rootPath,
    connectionId,
    activeWorktreeId: activeWorktree?.id,
    t
  })
  const { selectedPreset, editingNode } = catalog

  const workflow = useProjectWorkflowStart({
    selectedRepo,
    selectedFolder,
    activeWorktree,
    rootPath,
    host,
    harnessPolicy: harness.harnessPolicy,
    detectedVerifyCommand: harness.detectedProfile?.verifyCommand,
    labelOf: getNodeLabel,
    nameOf: getPresetLabel,
    startFolderWorkflow: runner.start
  })
  const noWorkflowHint = rootPath
    ? t(
        'auto.components.workbench.flow.emptyDescription',
        'Create a YAML workflow under .mio/workflows/ to customize your own steps, checks, and agents.'
      )
    : t(
        'auto.components.workbench.flow.emptyNoWorkspace',
        'Select a repository or folder below, then create a YAML workflow tailored to your project.'
      )

  async function submitRequirement() {
    const trimmed = requirement.trim()
    if (!trimmed || activeRun?.running || workflow.starting) {
      return
    }
    if (!selectedPreset) {
      toast.info(noWorkflowHint)
      return
    }
    if (
      !(await workflow.start(selectedPreset, trimmed, {
        agent: selectedAgent ?? 'claude',
        draft: agentDraft
      }))
    ) {
      return
    }
    writeNativeChatDraftCache(draftKey, '')
    setRequirement('')
    setComposerResetKey((k) => k + 1)
  }

  const isRunning = Boolean(activeRun?.running)
  const openWorktreeInTerminal = useCallback(
    (worktreeId: string) => {
      activateAndRevealWorktree(worktreeId, { executionHostId: host })
      useAppStore.getState().setActiveView('terminal')
    },
    [host]
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-chat-pane">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 scrollbar-sleek">
        <div className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
            <Workflow className="size-3.5 shrink-0 text-primary" />
            <span className="truncate">
              {selectedPreset
                ? getPresetLabel(selectedPreset)
                : t('auto.components.workbench.flow.emptyHeading', 'Custom Workflows')}
            </span>
            {selectedPreset?.filePath && rootPath ? (
              <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
                {selectedPreset.filePath.slice(rootPath.length).replace(/^[\\/]+/, '')}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <WorkbenchIssueWorkflow host={host} />
            <HarnessPolicyPopover
              policy={harness.harnessPolicy}
              hasRepo={Boolean(rootPath)}
              detectedProfile={harness.detectedProfile}
              onChangePolicy={harness.handleChangePolicy}
              onEditYaml={() => void harness.handleEditHarnessYaml()}
            />
            <IntentLedgerPopover
              rootPath={rootPath}
              host={host}
              connectionId={connectionId}
              activeWorktreeId={activeWorktree?.id}
            />
            <FactoryHealthPopover rootPath={rootPath} host={host} connectionId={connectionId} />
            {rootPath ? (
              <>
                {selectedPreset?.filePath ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isRunning}
                    onClick={() => void catalog.handleOpenOrCreateYaml(false)}
                  >
                    <FileCode2 className="size-3.5" />
                    {t('auto.components.workbench.flow.editYaml', 'Edit YAML')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={isRunning}
                  onClick={() => void catalog.handleOpenOrCreateYaml(true)}
                >
                  <Plus className="size-3.5" />
                  {t('auto.components.workbench.flow.newYaml', 'New YAML')}
                </Button>
                <WorkflowYamlGuidePopover
                  hasRepo={Boolean(rootPath)}
                  onOpenGuideDoc={() => openWorkbenchYamlGuide(rootPath, activeWorktree?.id)}
                />
              </>
            ) : null}
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-1 flex-col justify-center gap-3">
          {activeRun ? (
            <WorkflowRunProgressCard
              activeRun={activeRun}
              runStore={runner.runStore}
              onStop={runner.stop}
              onRetry={runner.retryFailed}
              onOpenWorktree={
                activeRun.worktreeId
                  ? () => openWorktreeInTerminal(activeRun.worktreeId!)
                  : undefined
              }
              onClose={runner.clearRun}
            />
          ) : selectedPreset ? (
            <>
              <WorkbenchWorkflowMap
                key={selectedPreset.id}
                preset={selectedPreset}
                defaultAgent={selectedAgent ?? 'claude'}
                labelOf={getNodeLabel}
                selected={catalog.editingNodeId ?? undefined}
                onSelect={(id) => catalog.setEditingNodeId((prev) => (prev === id ? null : id))}
                onInsertNode={catalog.handleInsertNode}
                onDeleteNode={catalog.handleDeleteNode}
              />

              {editingNode ? (
                <WorkflowNodeConfigStrip
                  key={`${selectedPreset.id}:${editingNode.id}`}
                  node={editingNode}
                  label={getNodeLabel(editingNode)}
                  canMoveLeft={selectedPreset.nodes.findIndex((n) => n.id === editingNode.id) > 0}
                  canMoveRight={
                    selectedPreset.nodes.findIndex((n) => n.id === editingNode.id) <
                    selectedPreset.nodes.length - 1
                  }
                  canDelete={selectedPreset.nodes.length > 1}
                  agentModel={agentObservation.model}
                  worktreeId={activeWorktree?.id}
                  hasYamlFile={Boolean(selectedPreset.filePath)}
                  onSave={(patch) => void catalog.handleSaveNodeConfig(editingNode.id, patch)}
                  onMove={(dir) => void catalog.handleMoveNode(editingNode.id, dir)}
                  onDelete={() => catalog.handleDeleteNode(editingNode.id)}
                  onClose={() => catalog.setEditingNodeId(null)}
                />
              ) : null}
            </>
          ) : (
            <WorkflowEmptyState
              hasRootPath={Boolean(rootPath)}
              disabled={isRunning}
              onCreateWorkflow={() => void catalog.handleOpenOrCreateYaml(true)}
            />
          )}
        </div>
      </div>

      <div className="@container/composer-field shrink-0 bg-chat-pane">
        <div className="native-chat-composer-gutter pt-2 pb-4">
          <div className="relative mx-auto w-full max-w-(--chat-content-max-width)">
            {workflow.error && (
              <p role="alert" className="mb-2 text-xs text-status-warning">
                {workflow.error}
              </p>
            )}
            <div
              className={cn(
                'group/composer native-chat-composer-card rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5 shadow-xs [contain:paint]'
              )}
            >
              <NativeChatPromptEditor
                key={`workflow-prompt-${composerResetKey}`}
                scopeKey={draftKey}
                imageRow={NO_IMAGES}
                inputRef={composerInputRef}
                isComposing={() => composingRef.current}
                initialValue={requirement}
                disabled={isRunning}
                onChange={(input) => setRequirement(input.value)}
                onSelect={() => {}}
                onCompositionStart={() => {
                  composingRef.current = true
                }}
                onCompositionEnd={() => {
                  composingRef.current = false
                }}
                onKeyDownCapture={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !composingRef.current &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault()
                    submitRequirement()
                  }
                }}
                placeholder={
                  selectedPreset
                    ? t(
                        'auto.components.workbench.flow.requirementPlaceholder',
                        'Describe your requirement or task (Enter to start)...'
                      )
                    : noWorkflowHint
                }
                className={cn(
                  'w-full bg-transparent px-2 py-1 text-sm outline-none',
                  'min-h-12 max-h-[calc(8lh+0.5rem)] text-chat-foreground-strong placeholder:text-chat-foreground-faint',
                  'overflow-y-auto scrollbar-sleek',
                  '[&[contenteditable=false]]:cursor-not-allowed [&[contenteditable=false]]:opacity-50'
                )}
              />
              <div className="mt-1 flex items-center justify-between gap-2 px-1.5 pb-0.5">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <AgentLaunchPicker
                    model={agentObservation.model}
                    worktreeId={activeWorktree?.id}
                    agent={selectedAgent}
                    value={agentDraft}
                    disabled={isRunning}
                    onPick={(agent, draft) => {
                      setSelectedAgent(agent)
                      setAgentDraft(draft)
                    }}
                  />
                  <WorkflowTargetFolderPicker
                    currentPath={rootPath}
                    currentLabel={selectedRepo?.displayName ?? null}
                    scopeKey={scopeKey}
                    onSelectTarget={setTarget}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {activeRun?.worktreeId ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        void activateAndRevealWorktree(activeRun.worktreeId!, {
                          executionHostId: host
                        })
                      }
                    >
                      <FolderOpen className="size-3.5" />
                      {t('auto.components.workbench.flow.openWorktree', 'Open Worktree')}
                    </Button>
                  ) : null}
                  {activeRun?.error && !isRunning ? (
                    <Button type="button" size="xs" variant="outline" onClick={runner.retryFailed}>
                      <RotateCcw className="size-3.5" />
                      {t('auto.components.workbench.flow.retryNode', 'Retry Node')}
                    </Button>
                  ) : null}
                  {isRunning ? (
                    <NativeChatComposerPrimaryButton
                      variant="destructive"
                      aria-label={t('auto.components.workbench.flow.stop', 'Stop')}
                      onClick={runner.stop}
                    >
                      <Square className="size-3.5 fill-current" />
                    </NativeChatComposerPrimaryButton>
                  ) : (
                    <NativeChatComposerPrimaryButton
                      disabled={workflow.starting || !selectedPreset || !requirement.trim()}
                      aria-label={t('auto.components.workbench.flow.start', 'Start Workflow')}
                      onClick={submitRequirement}
                    >
                      <ArrowUp className="size-4" />
                    </NativeChatComposerPrimaryButton>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
