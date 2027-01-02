import { MIO_BROWSER_PARTITION } from '../../../../shared/browser/browser-session-partition'
import type { BrowserSessionProfile } from '../../../../shared/browser/workspaces/browser-workspace-types'

export type RuntimeBrowserDesktopAdapter = {
  getDefaultProfile(): BrowserSessionProfile
  getProfile(profileId: string): BrowserSessionProfile | null | undefined
}

const DEFAULT_PROFILE: BrowserSessionProfile = {
  id: 'default',
  scope: 'default',
  partition: MIO_BROWSER_PARTITION,
  label: 'Default',
  source: null
}

const inertBrowserDesktopAdapter: RuntimeBrowserDesktopAdapter = {
  getDefaultProfile: () => DEFAULT_PROFILE,
  getProfile: (profileId) => (profileId === DEFAULT_PROFILE.id ? DEFAULT_PROFILE : undefined)
}

const SLOT = Symbol.for('mio.runtime.browserDesktopAdapter')
type SlotHost = { [SLOT]?: RuntimeBrowserDesktopAdapter | null }

export function getRuntimeBrowserDesktopAdapter(): RuntimeBrowserDesktopAdapter {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the symbol slot stores only RuntimeBrowserDesktopAdapter.
  return (globalThis as unknown as SlotHost)[SLOT] ?? inertBrowserDesktopAdapter
}
