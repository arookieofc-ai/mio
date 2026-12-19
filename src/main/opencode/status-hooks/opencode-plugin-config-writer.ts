import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isInstalledOpenCodePluginCurrentAsync,
  isOverlayOpenCodePluginCurrentAsync
} from '../../../shared/agent-launch/plugins/opencode/opencode-installed-plugin'
import {
  writeCanonicalOpenCodePluginAtomicallyAsync,
  writeOverlayOpenCodePluginAtomicallyAsync
} from '../../../shared/agent-launch/plugins/opencode/opencode-plugin-atomic-write'
import {
  writeOpenCodeTuiPluginAsync,
  writeOpenCodeTuiPluginDirectoryAsync
} from '../../../shared/agent-launch/plugins/opencode/opencode-tui-plugin-install'

let cachedSourceBytes: { source: string; bytes: Buffer } | null = null

function encodePluginSource(source: string): Buffer {
  if (cachedSourceBytes?.source === source) {
    return cachedSourceBytes.bytes
  }
  const bytes = Buffer.from(source, 'utf8')
  cachedSourceBytes = { source, bytes }
  return bytes
}

export async function writeOpenCodePluginConfig(options: {
  configDir: string
  pluginFileName: string
  getSource: () => string
  installsTuiPlugin: boolean
  tuiOnlyDirectory: string | undefined
  ownership: 'canonical' | 'overlay'
}): Promise<void> {
  const pluginsDir = join(options.configDir, 'plugins')
  await mkdir(pluginsDir, { recursive: true })
  const pluginPath = join(pluginsDir, options.pluginFileName)
  const source = options.getSource()
  if (options.tuiOnlyDirectory) {
    await writeOpenCodeTuiPluginDirectoryAsync(
      pluginsDir,
      options.tuiOnlyDirectory,
      source,
      options.ownership
    )
    return
  }
  if (options.installsTuiPlugin) {
    await writeOpenCodeTuiPluginAsync(pluginsDir, options.pluginFileName, source, options.ownership)
  }
  const overlay = options.ownership === 'overlay'
  const sourceBytes = encodePluginSource(source)
  const current = await (overlay
    ? isOverlayOpenCodePluginCurrentAsync(pluginPath, sourceBytes)
    : isInstalledOpenCodePluginCurrentAsync(pluginPath, sourceBytes))
  if (!current) {
    const write = overlay
      ? writeOverlayOpenCodePluginAtomicallyAsync
      : writeCanonicalOpenCodePluginAtomicallyAsync
    await write(pluginPath, source)
  }
}
