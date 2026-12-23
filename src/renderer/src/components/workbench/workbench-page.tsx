import { useWorkflowTarget } from './use-workflow-target'
import { useCallback, useState, type ReactNode } from 'react'
import { FileCode2, Play, Plus, Workflow } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Textarea } from '../ui/textarea'
import { Button } from '../ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { useAppStore } from '@/store/index'
import {
  readNativeChatDraftCache,
  writeNativeChatDraftCache
} from '../native-chat/drafts/native-chat-draft-views'
import { AgentLaunchPicker } from '../agent/AgentLaunchPicker'
import { useAgentMenuObservation } from '../agent/launch-menu/use-new-tab-agent-menu-rows'
import type { WorkflowAgentSelection } from './workflow-agent-turn'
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

function WorkflowStartPopover({
  draftKey,
  starting,
  error,
  onStart,
  children
}: {
  draftKey: string
  starting: boolean
  error: string
  onStart: (requirement: string) => Promise<boolean>
  children: ReactNode
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [requirement, setRequirement] = useState(() => readNativeChatDraftCache(draftKey))
  const startLabel = t('auto.components.workbench.flow.start', 'Start Workflow')
  const placeholder = t(
    'auto.components.workbench.flow.requirementPlaceholder',
    'Describe your requirement or task (Enter to start)...'
  )

  function updateRequirement(value: string) {
    setRequirement(value)
    writeNativeChatDraftCache(draftKey, value)
  }

  async function submit() {
    const text = requirement.trim()
    if (!starting && text && (await onStart(text))) {
      updateRequirement('')
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="xs">
          <Play className="size-3" />
          {startLabel}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)]">
        <div className="grid gap-3 p-3">
          <Textarea
            aria-label={placeholder}
            placeholder={placeholder}
            rows={3}
            value={requirement}
            disabled={starting}
            onChange={(event) => updateRequirement(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void submit()
              }
            }}
          />
          {error && (
            <p role="alert" className="break-words text-xs text-status-warning">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {children}
            <Button
              type="button"
              size="sm"
              disabled={starting || !requirement.trim()}
              onClick={() => void submit()}
            >
              {startLabel}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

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
  const [selection, setSelection] = useState<WorkflowAgentSelection>({ agent: 'claude' })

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

  const targetPicker = (
    <WorkflowTargetFolderPicker
      currentPath={rootPath}
      currentLabel={selectedRepo?.displayName ?? null}
      scopeKey={scopeKey}
      onSelectTarget={setTarget}
    />
  )
  const isRunning = Boolean(activeRun?.running)
  const openWorktreeInTerminal = useCallback(
    (worktreeId: string) => {
      activateAndRevealWorktree(worktreeId, { executionHostId: host })
      useAppStore.getState().setActiveView('terminal')
    },
    [host]
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-chat-pane scrollbar-sleek">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 py-2">
        {rootPath && targetPicker}
        <div className="mr-auto flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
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

        {selectedPreset && !isRunning ? (
          <WorkflowStartPopover
            key={selectedPreset.id}
            draftKey={`workbench-workflow-prompt:${scopeKey}`}
            starting={workflow.starting}
            error={workflow.error}
            onStart={(text) => workflow.start(selectedPreset, text, selection)}
          >
            <AgentLaunchPicker
              model={agentObservation.model}
              worktreeId={activeWorktree?.id}
              agent={selection.agent}
              value={selection.draft}
              disabled={workflow.starting}
              onPick={(agent, draft) => setSelection({ agent, draft })}
            />
          </WorkflowStartPopover>
        ) : null}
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

      <div
        className={cn(
          'flex flex-1 flex-col justify-center gap-3',
          (activeRun || !selectedPreset) && 'mx-auto w-full max-w-(--chat-content-max-width) p-4'
        )}
      >
        {activeRun ? (
          <WorkflowRunProgressCard
            activeRun={activeRun}
            runStore={runner.runStore}
            onStop={runner.stop}
            onRetry={runner.retryFailed}
            onOpenWorktree={
              activeRun.worktreeId ? () => openWorktreeInTerminal(activeRun.worktreeId!) : undefined
            }
            onClose={runner.clearRun}
          />
        ) : selectedPreset ? (
          <>
            <WorkbenchWorkflowMap
              key={selectedPreset.id}
              preset={selectedPreset}
              defaultAgent={selection.agent}
              labelOf={getNodeLabel}
              selected={catalog.editingNodeId ?? undefined}
              onSelect={(id) => catalog.setEditingNodeId((prev) => (prev === id ? null : id))}
              onInsertNode={catalog.handleInsertNode}
              onDeleteNode={catalog.handleDeleteNode}
            />

            {editingNode ? (
              <div className="px-3 pb-3">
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
              </div>
            ) : null}
          </>
        ) : (
          <>
            <WorkflowEmptyState
              hasRootPath={Boolean(rootPath)}
              disabled={isRunning}
              onCreateWorkflow={() => void catalog.handleOpenOrCreateYaml(true)}
            />
            {!rootPath && <div className="self-center">{targetPicker}</div>}
          </>
        )}
      </div>
    </div>
  )
}
