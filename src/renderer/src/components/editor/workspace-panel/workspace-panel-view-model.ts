import { useCallback, useState, type KeyboardEvent } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useWorkspacePanelControls } from './workspace-panel-controls'
import { hideWorkspacePanel } from './workspace-panel-state'
import {
  clampWorkspaceBottomPanelHeight,
  measureWorkspaceBottomPanelMaxHeight,
  persistWorkspaceBottomPanelHeight,
  readWorkspaceBottomPanelHeight,
  WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT
} from './workspace-bottom-panel-height'

export function useWorkspacePanelViewModel({
  inAppRail = false,
  toolsDock
}: { inAppRail?: boolean; toolsDock?: HTMLElement | null } = {}) {
  const t = useTranslate()
  const { views, current, toggle, regionId } = useWorkspacePanelControls()
  const [panelHeight, setPanelHeight] = useState(readWorkspaceBottomPanelHeight)
  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLElement>({
    axis: 'y',
    isOpen: Boolean(current),
    width: panelHeight,
    minWidth: WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT,
    maxWidth: Number.POSITIVE_INFINITY,
    deltaSign: -1,
    setWidth: (nextHeight) => {
      const height = clampWorkspaceBottomPanelHeight(nextHeight)
      setPanelHeight(height)
      persistWorkspaceBottomPanelHeight(height)
    },
    measureStartSize: (section) => section.offsetHeight,
    measureMaxSize: measureWorkspaceBottomPanelMaxHeight,
    applyRenderedSize: (section, size) => {
      section.style.height = current ? `${size}px` : ''
    },
    onResizeEnd: (movedTo) => {
      if (movedTo !== null) {
        persistWorkspaceBottomPanelHeight(movedTo)
      }
    }
  })
  const resizeWithKeyboard = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
        return
      }
      event.preventDefault()
      const section = containerRef.current
      if (!section) {
        return
      }
      const nextHeight = clampWorkspaceBottomPanelHeight(
        section.offsetHeight + (event.key === 'ArrowUp' ? 8 : -8),
        measureWorkspaceBottomPanelMaxHeight(section)
      )
      section.style.height = `${nextHeight}px`
      setPanelHeight(nextHeight)
      persistWorkspaceBottomPanelHeight(nextHeight)
      event.currentTarget.setAttribute('aria-valuenow', String(nextHeight))
    },
    [containerRef]
  )
  const close = useCallback(() => {
    if (current) {
      hideWorkspacePanel(current)
    }
  }, [current])

  return {
    views,
    current,
    currentLabel: views.find((view) => view.id === current?.view)?.label,
    toggle,
    close,
    regionId,
    panelHeight,
    containerRef,
    isResizing,
    onResizeStart,
    resizeWithKeyboard,
    resizeLabel: t('workspacePanel.resize', 'Resize workspace panel'),
    collapseLabel: t('workspacePanel.collapse', 'Collapse panel'),
    minHeight: WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT,
    shouldRender: Boolean(views.length) && !(inAppRail && !current),
    shouldRenderSection: !toolsDock || Boolean(current)
  }
}

export type WorkspacePanelViewModel = ReturnType<typeof useWorkspacePanelViewModel>
