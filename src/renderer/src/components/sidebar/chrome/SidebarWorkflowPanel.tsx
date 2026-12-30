import { useCallback } from 'react'
import {
  BookOpen,
  CalendarClock,
  ChevronLeft,
  Ellipsis,
  Plus,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useActiveRepo } from '@/store/repos/use-repository-catalog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HideSidebarMenu } from './sidebar-nav-controls'
import { toast } from 'sonner'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { SidebarWorkflowList } from './SidebarWorkflowList'
import { SidebarContentViewport } from '../SidebarContentViewport'
import { useWorkflowSelectionStore } from '../../workbench/workflow-presets'
import { createSampleWorkflowYamlFile } from '../../workbench/workflow-yaml-io'
import {
  HARNESS_POLICY_REL_PATH,
  loadHarnessPolicy,
  saveHarnessPolicy
} from '../../workbench/harness-policy-io'

function SidebarWorkflowActions(): React.JSX.Element {
  const t = useTranslate()
  const optionsLabel = t('workbench.workflowNavMenu.options', 'Workflow options')
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeWorktree = useAppStore((s) =>
    activeWorktreeId ? (s.getKnownWorktreeById(activeWorktreeId) ?? null) : null
  )
  const repo = useActiveRepo()
  const targetDir = useWorkflowSelectionStore((s) => s.targetDir)
  const rootPath = targetDir ?? activeWorktree?.path ?? repo?.path ?? null
  const connectionId =
    targetDir && targetDir !== repo?.path ? undefined : (repo?.connectionId ?? undefined)

  const setSelectedWorkflowId = useWorkflowSelectionStore((s) => s.setSelectedWorkflowId)
  const triggerWorkflowRefresh = useWorkflowSelectionStore((s) => s.triggerWorkflowRefresh)

  const openFileInEditor = useCallback(
    (
      filePath: string,
      relativePath: string,
      language: string,
      mode: 'edit' | 'markdown-preview'
    ) => {
      const state = useAppStore.getState()
      state.openFile({
        filePath,
        relativePath,
        worktreeId: activeWorktreeId ?? '',
        language,
        mode
      })
      state.setActiveView('terminal')
    },
    [activeWorktreeId]
  )

  const handleCreateWorkflow = useCallback(async () => {
    if (!rootPath) {
      return
    }
    try {
      const { fileName, relPath, filePath } = await createSampleWorkflowYamlFile(
        rootPath,
        connectionId
      )
      setSelectedWorkflowId(`yaml:${fileName}`)
      triggerWorkflowRefresh()
      if (activeWorktreeId) {
        openFileInEditor(filePath, relPath, 'yaml', 'edit')
      }
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }, [
    activeWorktreeId,
    connectionId,
    openFileInEditor,
    rootPath,
    setSelectedWorkflowId,
    triggerWorkflowRefresh
  ])

  const handleEditHarness = useCallback(async () => {
    if (!rootPath) {
      return
    }
    try {
      const policy = await loadHarnessPolicy(rootPath, connectionId)
      const savedPath = await saveHarnessPolicy(policy, rootPath, connectionId)
      if (savedPath && activeWorktreeId) {
        openFileInEditor(savedPath, HARNESS_POLICY_REL_PATH, 'yaml', 'edit')
      }
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }, [activeWorktreeId, connectionId, openFileInEditor, rootPath])

  const handleOpenGuide = useCallback(() => {
    if (!rootPath) {
      return
    }
    const relPath = 'docs/workbench-yaml-guide.md'
    const filePath = `${rootPath.replace(/[\\/]+$/, '')}/${relPath}`
    openFileInEditor(filePath, relPath, 'markdown', 'markdown-preview')
  }, [openFileInEditor, rootPath])

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost-inset" size="icon-xs" aria-label={optionsLabel}>
              <Ellipsis className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{optionsLabel}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={!rootPath} onSelect={() => void handleCreateWorkflow()}>
          <Plus className="size-3.5" />
          {t('workbench.workflowNavMenu.newWorkflow', '新建工作流')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={triggerWorkflowRefresh}>
          <RefreshCw className="size-3.5" />
          {t('workbench.workflowNavMenu.refresh', '刷新工作流列表')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!rootPath} onSelect={() => void handleEditHarness()}>
          <ShieldCheck className="size-3.5" />
          {t('workbench.workflowNavMenu.editHarness', '编辑 Harness 策略')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!rootPath} onSelect={handleOpenGuide}>
          <BookOpen className="size-3.5" />
          {t('workbench.workflowNavMenu.openGuide', 'YAML 语法文档')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SidebarWorkflowPanel({
  onBack,
  backRef
}: {
  onBack?: () => void
  backRef: React.Ref<HTMLButtonElement>
}): React.JSX.Element {
  const t = useTranslate()
  const automationsActive = useAppStore((s) => s.activeView === 'automations')
  const showAutomations = useAppStore((s) => s.settings?.showAutomationsButton !== false)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const openAutomations = useAppStore((s) => s.openAutomationsPage)
  const openWorkbench = useAppStore((s) => s.openWorkbenchPage)
  const projectsLabel = t('dashboard.sidebar.projects', 'Projects')
  return (
    <SidebarContentViewport>
      <div className="flex h-9 shrink-0 items-center gap-1.5 px-2">
        {onBack ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                ref={backRef}
                variant="ghost-inset"
                size="icon-xs"
                aria-label={projectsLabel}
                onClick={onBack}
              >
                <ChevronLeft className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{projectsLabel}</TooltipContent>
          </Tooltip>
        ) : null}
        <h2 className="min-w-0 flex-1 truncate px-2 text-[13px] font-medium text-worktree-sidebar-foreground">
          {t('auto.components.sidebar.SidebarNav.workflow', 'Workflow')}
        </h2>
      </div>
      <div className="flex flex-col gap-0.5 px-2">
        {showAutomations || automationsActive ? (
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <Button
                variant={automationsActive ? 'secondary' : 'ghost'}
                size="sm"
                className="justify-start"
                aria-current={automationsActive ? 'page' : undefined}
                onClick={automationsActive ? undefined : openAutomations}
              >
                <CalendarClock className="size-3.5" />
                {t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')}
              </Button>
            </ContextMenuTrigger>
            <HideSidebarMenu onHide={() => void updateSettings({ showAutomationsButton: false })} />
          </ContextMenu>
        ) : null}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 flex-1 justify-start"
            aria-current={!automationsActive ? 'page' : undefined}
            onClick={automationsActive ? openWorkbench : undefined}
          >
            <span className="truncate">
              {t('auto.components.workbench.flow.emptyHeading', 'Custom Workflows')}
            </span>
          </Button>
          <SidebarWorkflowActions />
        </div>
      </div>
      <SidebarWorkflowList />
    </SidebarContentViewport>
  )
}
