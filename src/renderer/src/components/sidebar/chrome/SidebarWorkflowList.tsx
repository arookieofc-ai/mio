import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, FileCode2, Pencil, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useActiveRepo } from '@/store/repos/use-repository-catalog'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  resolvePresetDescription,
  resolvePresetLabel,
  useWorkflowSelectionStore,
  type WorkflowPreset
} from '../../workbench/workflow-presets'
import { toast } from 'sonner'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { loadRepoYamlWorkflows, serializeWorkflowYaml } from '../../workbench/workflow-yaml'
import { createSampleWorkflowYamlFile, writeWorkbenchFile } from '../../workbench/workflow-yaml-io'

function SidebarWorkflowItem({
  label,
  active,
  onSelect,
  onEditYaml,
  onRename,
  onDuplicate,
  onDelete
}: {
  label: string
  active: boolean
  onSelect: () => void
  onEditYaml: () => void
  onRename: (nextName: string) => Promise<void>
  onDuplicate: () => void
  onDelete: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState(label)
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingRenameFocusRef = useRef(false)

  const startRename = (): void => {
    pendingRenameFocusRef.current = true
    setDraftName(label)
    setRenaming(true)
  }

  const commitRename = async (): Promise<void> => {
    const trimmed = draftName.trim()
    setRenaming(false)
    if (trimmed && trimmed !== label) {
      await onRename(trimmed)
    }
  }

  useEffect(() => {
    if (!renaming) {
      return
    }
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(raf)
  }, [renaming])

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        {renaming ? (
          <div className="flex w-full items-center gap-1.5 rounded-md bg-worktree-sidebar-accent/70 px-2 py-0.5">
            <FileCode2 className="size-3 shrink-0 opacity-70" />
            <input
              ref={inputRef}
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (isImeOwnedKeyboardEvent(e)) {
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void commitRename()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setRenaming(false)
                }
              }}
              className="w-full min-w-0 bg-transparent text-[12px] text-worktree-sidebar-foreground outline-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            aria-current={active || undefined}
            data-current={active || undefined}
            className={cn(
              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-worktree-sidebar-ring',
              active
                ? 'bg-worktree-sidebar-accent font-medium text-worktree-sidebar-accent-foreground'
                : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
            )}
          >
            <FileCode2 className="size-3 shrink-0 opacity-70" />
            <span className="truncate">{label}</span>
          </button>
        )}
      </ContextMenuTrigger>

      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (pendingRenameFocusRef.current) {
            pendingRenameFocusRef.current = false
            e.preventDefault()
          }
        }}
      >
        <ContextMenuItem onSelect={onEditYaml}>
          <FileCode2 className="size-3.5" />
          {t('workbench.workflowMenu.editYaml', '编辑 YAML')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={startRename}>
          <Pencil className="size-3.5" />
          {t('workbench.workflowMenu.rename', '重命名')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={onDuplicate}>
          <Copy className="size-3.5" />
          {t('workbench.workflowMenu.duplicate', '创建副本')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 className="size-3.5" />
          {t('workbench.workflowMenu.delete', '删除')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function SidebarWorkflowList(): React.JSX.Element {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const active = useAppStore((s) => s.activeView === 'workbench')
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeWorktree = useAppStore((s) =>
    activeWorktreeId ? (s.getKnownWorktreeById(activeWorktreeId) ?? null) : null
  )
  const repo = useActiveRepo()
  const targetDir = useWorkflowSelectionStore((s) => s.targetDir)
  const rootPath = targetDir ?? activeWorktree?.path ?? repo?.path ?? null
  const connectionId =
    targetDir && targetDir !== repo?.path ? undefined : (repo?.connectionId ?? undefined)

  const selectedWorkflowId = useWorkflowSelectionStore((s) => s.selectedWorkflowId)
  const setSelectedWorkflowId = useWorkflowSelectionStore((s) => s.setSelectedWorkflowId)
  const triggerWorkflowRefresh = useWorkflowSelectionStore((s) => s.triggerWorkflowRefresh)
  const refreshToken = useWorkflowSelectionStore((s) => s.refreshToken)
  const [yamlWorkflows, setYamlWorkflows] = useState<WorkflowPreset[]>([])

  useEffect(() => {
    if (!rootPath) {
      setYamlWorkflows([])
      return
    }
    let cancelled = false
    void loadRepoYamlWorkflows(rootPath, connectionId).then((loaded) => {
      if (!cancelled) {
        setYamlWorkflows(loaded)
        const currentSelected = useWorkflowSelectionStore.getState().selectedWorkflowId
        if (loaded.length === 0) {
          if (currentSelected !== null) {
            setSelectedWorkflowId(null)
          }
        } else if (!loaded.some((w) => w.id === currentSelected)) {
          setSelectedWorkflowId(loaded[0].id)
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [connectionId, refreshToken, rootPath, setSelectedWorkflowId])

  const openYamlInEditor = useCallback(
    (filePath: string) => {
      if (!rootPath) {
        return
      }
      const relativePath = filePath.slice(rootPath.length).replace(/^[\\/]+/, '')
      const state = useAppStore.getState()
      state.openFile({
        filePath,
        relativePath,
        worktreeId: activeWorktreeId ?? '',
        language: 'yaml',
        mode: 'edit'
      })
      state.setActiveView('terminal')
    },
    [activeWorktreeId, rootPath]
  )

  const handleCreateWorkflow = useCallback(async () => {
    if (!rootPath) {
      return
    }
    try {
      const { fileName, filePath } = await createSampleWorkflowYamlFile(rootPath, connectionId)
      setSelectedWorkflowId(`yaml:${fileName}`)
      triggerWorkflowRefresh()
      if (activeWorktreeId) {
        openYamlInEditor(filePath)
      }
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }, [
    activeWorktreeId,
    connectionId,
    openYamlInEditor,
    rootPath,
    setSelectedWorkflowId,
    triggerWorkflowRefresh
  ])

  const handleRename = useCallback(
    async (preset: WorkflowPreset, nextName: string) => {
      if (!preset.filePath) {
        return
      }
      const content = serializeWorkflowYaml(
        nextName,
        resolvePresetDescription(preset, t),
        preset.nodes
      )
      await window.api.fs.writeFile({ filePath: preset.filePath, content, connectionId })
      triggerWorkflowRefresh()
    },
    [connectionId, t, triggerWorkflowRefresh]
  )

  const handleDuplicate = useCallback(
    async (preset: WorkflowPreset) => {
      if (!rootPath) {
        return
      }
      try {
        const baseLabel = resolvePresetLabel(preset, t)
        const slug = `workflow-${Date.now().toString().slice(-4)}`
        const fileName = `${slug}.yml`
        const content = serializeWorkflowYaml(
          `${baseLabel} (Copy)`,
          resolvePresetDescription(preset, t),
          preset.nodes
        )
        await writeWorkbenchFile(rootPath, ['.mio', 'workflows'], fileName, content, connectionId)
        setSelectedWorkflowId(`yaml:${fileName}`)
        triggerWorkflowRefresh()
      } catch (error) {
        toast.error(errorMessage(error))
      }
    },
    [connectionId, rootPath, setSelectedWorkflowId, t, triggerWorkflowRefresh]
  )

  const handleDelete = useCallback(
    async (preset: WorkflowPreset) => {
      if (!preset.filePath) {
        return
      }
      const label = resolvePresetLabel(preset, t)
      const confirmed = await confirm({
        title: t('workbench.workflowMenu.deleteTitle', '删除工作流'),
        description: t(
          'workbench.workflowMenu.deleteYamlDescription',
          '确定要删除工作流「{{name}}」吗？这将从 .mio/workflows 中移除对应的 YAML 文件。',
          { name: label }
        ),
        confirmLabel: t('workbench.workflowMenu.deleteConfirm', '删除'),
        cancelLabel: t('workbench.workflowMenu.deleteCancel', '取消'),
        confirmVariant: 'destructive'
      })
      if (!confirmed) {
        return
      }
      await window.api.fs.deletePath({ targetPath: preset.filePath, connectionId })
      triggerWorkflowRefresh()
      if (useWorkflowSelectionStore.getState().selectedWorkflowId === preset.id) {
        const nextPreset = yamlWorkflows.find((w) => w.id !== preset.id)
        setSelectedWorkflowId(nextPreset?.id ?? null)
      }
    },
    [confirm, connectionId, setSelectedWorkflowId, t, triggerWorkflowRefresh, yamlWorkflows]
  )

  if (yamlWorkflows.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 px-3 py-2 text-xs text-worktree-sidebar-foreground/60">
        <p>
          {t(
            'workbench.workflowNavMenu.emptySidebar',
            'No custom workflows yet. Create a YAML file in .mio/workflows/.'
          )}
        </p>
        {rootPath ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void handleCreateWorkflow()}
          >
            <Plus className="size-3.5" />
            {t('workbench.workflowNavMenu.newWorkflow', '新建工作流')}
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-0.5 px-2 pb-2">
      {yamlWorkflows.map((preset) => {
        const label = resolvePresetLabel(preset, t)
        return (
          <SidebarWorkflowItem
            key={preset.id}
            label={label}
            active={active && selectedWorkflowId === preset.id}
            onSelect={() => {
              setSelectedWorkflowId(preset.id)
              if (!active) {
                useAppStore.getState().openWorkbenchPage()
              }
            }}
            onEditYaml={() => {
              if (preset.filePath) {
                openYamlInEditor(preset.filePath)
              }
            }}
            onRename={(nextName) => handleRename(preset, nextName)}
            onDuplicate={() => void handleDuplicate(preset)}
            onDelete={() => void handleDelete(preset)}
          />
        )
      })}
    </div>
  )
}
