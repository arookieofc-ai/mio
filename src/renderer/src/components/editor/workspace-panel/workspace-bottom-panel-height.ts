export const WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT = 144
export const WORKSPACE_BOTTOM_PANEL_DEFAULT_HEIGHT = 300

const WORKSPACE_BOTTOM_PANEL_HEIGHT_STORAGE_KEY = 'mio.workspace-bottom-panel-height'
const WORKSPACE_BOTTOM_PANEL_VIEWPORT_RATIO = 0.7

function viewportMaximum(): number {
  const viewportHeight = typeof window === 'undefined' ? 900 : window.innerHeight
  return Math.max(
    WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT,
    Math.floor(viewportHeight * WORKSPACE_BOTTOM_PANEL_VIEWPORT_RATIO)
  )
}

export function clampWorkspaceBottomPanelHeight(
  height: number,
  maximum = viewportMaximum()
): number {
  return Math.min(maximum, Math.max(WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT, Math.round(height)))
}

export function readWorkspaceBottomPanelHeight(): number {
  if (typeof window === 'undefined') {
    return WORKSPACE_BOTTOM_PANEL_DEFAULT_HEIGHT
  }
  try {
    const raw = window.localStorage.getItem(WORKSPACE_BOTTOM_PANEL_HEIGHT_STORAGE_KEY)
    if (raw === null) {
      return WORKSPACE_BOTTOM_PANEL_DEFAULT_HEIGHT
    }
    const saved = Number(raw)
    return Number.isFinite(saved)
      ? clampWorkspaceBottomPanelHeight(saved)
      : WORKSPACE_BOTTOM_PANEL_DEFAULT_HEIGHT
  } catch {
    return WORKSPACE_BOTTOM_PANEL_DEFAULT_HEIGHT
  }
}

export function persistWorkspaceBottomPanelHeight(height: number): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(
      WORKSPACE_BOTTOM_PANEL_HEIGHT_STORAGE_KEY,
      String(clampWorkspaceBottomPanelHeight(height))
    )
  } catch {
    // Storage can be unavailable in restricted renderer contexts.
  }
}

export function measureWorkspaceBottomPanelMaxHeight(section: HTMLElement): number {
  const parentHeight = section.parentElement?.getBoundingClientRect().height ?? 0
  const availableHeight = parentHeight > 0 ? parentHeight - 48 : viewportMaximum()
  return Math.max(
    WORKSPACE_BOTTOM_PANEL_MIN_HEIGHT,
    Math.min(viewportMaximum(), Math.floor(availableHeight))
  )
}
