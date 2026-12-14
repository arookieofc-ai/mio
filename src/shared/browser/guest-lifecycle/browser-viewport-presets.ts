import type {
  BrowserViewportOverride,
  BrowserViewportPresetId
} from '../workspaces/browser-workspace-types'

export type BrowserViewportPreset = {
  id: BrowserViewportPresetId
  label: string
  width: number
  height: number
  deviceScaleFactor: number
  mobile: boolean
}

function viewportPreset<
  Id extends BrowserViewportPresetId,
  Name extends string,
  Width extends number,
  Height extends number,
  Scale extends number,
  Mobile extends boolean
>(id: Id, name: Name, width: Width, height: Height, deviceScaleFactor: Scale, mobile: Mobile) {
  return {
    id,
    label: `${name} — ${width} × ${height}`,
    width,
    height,
    deviceScaleFactor,
    mobile
  } as const
}

// Match Chrome DevTools dimensions and 2x mobile/tablet assets; mobile enables touch and small-viewport CSS.
export const BROWSER_VIEWPORT_PRESETS = [
  viewportPreset('mobile-s', 'Mobile S', 320, 568, 2, true),
  viewportPreset('mobile-m', 'Mobile M', 375, 667, 2, true),
  viewportPreset('mobile-l', 'Mobile L', 425, 812, 2, true),
  viewportPreset('tablet', 'Tablet', 768, 1024, 2, true),
  viewportPreset('laptop', 'Laptop', 1024, 768, 1, false),
  viewportPreset('laptop-l', 'Laptop L', 1440, 900, 1, false),
  viewportPreset('desktop', 'Desktop', 1920, 1080, 1, false)
] as const satisfies readonly BrowserViewportPreset[]

export function getBrowserViewportPreset(
  id: BrowserViewportPresetId | null | undefined
): BrowserViewportPreset | null {
  if (!id) {
    return null
  }
  return BROWSER_VIEWPORT_PRESETS.find((p) => p.id === id) ?? null
}

export function browserViewportPresetToOverride(
  preset: BrowserViewportPreset
): BrowserViewportOverride {
  return {
    width: preset.width,
    height: preset.height,
    deviceScaleFactor: preset.deviceScaleFactor,
    mobile: preset.mobile
  }
}
