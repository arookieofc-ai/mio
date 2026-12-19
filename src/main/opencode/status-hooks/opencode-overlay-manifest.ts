import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { safeRemoveOverlay } from '../../pty/scrollback/overlay-mirror'

export const OPENCODE_OVERLAY_MANIFEST_FILE = '.mio-opencode-overlay-manifest.json'
export type OpenCodeOverlayManifest = {
  topLevelEntries: string[]
  pluginEntries: string[]
  sourceConfigDir?: string
}

export async function readOpenCodeOverlayManifest(
  overlayDir: string
): Promise<OpenCodeOverlayManifest> {
  const empty = { topLevelEntries: [], pluginEntries: [] }
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(overlayDir, OPENCODE_OVERLAY_MANIFEST_FILE), 'utf8')
    )
    if (!parsed || typeof parsed !== 'object') {
      return empty
    }
    return {
      ...('sourceConfigDir' in parsed && typeof parsed.sourceConfigDir === 'string'
        ? { sourceConfigDir: parsed.sourceConfigDir }
        : {}),
      topLevelEntries:
        'topLevelEntries' in parsed && Array.isArray(parsed.topLevelEntries)
          ? parsed.topLevelEntries.filter((entry): entry is string => typeof entry === 'string')
          : [],
      pluginEntries:
        'pluginEntries' in parsed && Array.isArray(parsed.pluginEntries)
          ? parsed.pluginEntries.filter((entry): entry is string => typeof entry === 'string')
          : []
    }
  } catch {
    return empty
  }
}

export async function writeOpenCodeOverlayManifest(
  overlayDir: string,
  manifest: OpenCodeOverlayManifest
): Promise<void> {
  await writeFile(
    join(overlayDir, OPENCODE_OVERLAY_MANIFEST_FILE),
    `${JSON.stringify(manifest, null, 2)}\n`
  )
}

export async function clearOpenCodeOverlayManifestEntries(
  overlayDir: string,
  manifest: OpenCodeOverlayManifest,
  pluginFileName: string
): Promise<void> {
  for (const entryName of manifest.topLevelEntries) {
    await safeRemoveOverlay(join(overlayDir, entryName), overlayDir)
  }
  const overlayPluginsDir = join(overlayDir, 'plugins')
  for (const entryName of manifest.pluginEntries) {
    if (entryName === pluginFileName) {
      continue
    }
    await safeRemoveOverlay(join(overlayPluginsDir, entryName), overlayPluginsDir)
  }
}
