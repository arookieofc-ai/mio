import { getRuntimeBrowserPageRegistry } from '../../browser/client-pages/runtime-browser-page-registry'
import { hasRuntimeBrowserEngineSessionTab } from '../../browser/installation/runtime-browser-commands-factory'
import type { RuntimeSessionTabsInventoryPublication } from '../inventory/session-tabs-inventory-publication'

export function hasLiveMobileSessionBrowserRows(
  runtime: RuntimeSessionTabsInventoryPublication,
  worktreeId: string | undefined
): boolean {
  return (
    worktreeId !== undefined &&
    (getRuntimeBrowserPageRegistry(runtime).listPages(worktreeId).length > 0 ||
      hasRuntimeBrowserEngineSessionTab(worktreeId))
  )
}
