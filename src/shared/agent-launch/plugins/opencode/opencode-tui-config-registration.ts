import { readFileSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  applyEdits,
  findNodeAtLocation,
  modify,
  parseTree,
  type Edit,
  type ParseError
} from 'jsonc-parser'
import { isDefinitiveAbsence } from '../../../errors/definitive-filesystem-absence'
import {
  writeCanonicalOpenCodePluginAtomically,
  writeCanonicalOpenCodePluginAtomicallyAsync,
  writeOverlayOpenCodePluginAtomically,
  writeOverlayOpenCodePluginAtomicallyAsync
} from './opencode-plugin-atomic-write'

export class InvalidOpenCodeTuiConfigError extends Error {}

function computeUpdatedOpenCodeTuiConfig(
  text: string,
  sourceDir: string,
  entry: string,
  ownership: 'canonical' | 'overlay'
): string | null {
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { allowTrailingComma: true })
  if (errors.length || root?.type !== 'object') {
    throw new InvalidOpenCodeTuiConfigError('Cannot register OpenCode TUI plugin in invalid config')
  }
  const list = findNodeAtLocation(root, ['plugin'])
  if (list && list.type !== 'array') {
    throw new InvalidOpenCodeTuiConfigError(
      'Cannot register OpenCode TUI plugin in invalid plugin list'
    )
  }
  const plugin = pathToFileURL(entry).href
  const rebase = (item: string): string =>
    ownership === 'overlay' && /^\.{1,2}[\\/]/.test(item)
      ? pathToFileURL(resolve(sourceDir, item)).href
      : item
  // Edit single elements: replacing the whole list would drop the user's comments inside it.
  const edits: Edit[] = []
  let registered = false
  for (const item of list?.children ?? []) {
    const node = item.type === 'array' ? item.children?.[0] : item
    if (node?.type !== 'string') {
      continue
    }
    const value = rebase(node.value)
    registered ||= node === item && value === plugin
    if (value !== node.value) {
      edits.push({ offset: node.offset, length: node.length, content: JSON.stringify(value) })
    }
  }
  const rebased = applyEdits(text, edits)
  const updated = registered
    ? rebased
    : applyEdits(
        rebased,
        modify(rebased, list ? ['plugin', -1] : ['plugin'], list ? plugin : [plugin], {
          formattingOptions: { tabSize: 2, insertSpaces: true }
        })
      )
  return updated === text ? null : updated
}

/** Register 1.x's explicit TUI entry without changing other settings or overlay targets. */
export function registerOpenCodeTuiPlugin(
  configDir: string,
  entry: string,
  ownership: 'canonical' | 'overlay'
): void {
  let configPath = join(configDir, 'tui.json')
  let text = '{}\n'
  let configExists = false
  for (const name of ['tui.jsonc', 'tui.json']) {
    const candidate = join(configDir, name)
    try {
      text = readFileSync(candidate, 'utf8')
      configPath = candidate
      configExists = true
      break
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
  }
  const sourceDir = configExists ? dirname(realpathSync(configPath)) : configDir
  const updated = computeUpdatedOpenCodeTuiConfig(text, sourceDir, entry, ownership)
  if (updated === null) {
    return
  }
  const write =
    ownership === 'canonical'
      ? writeCanonicalOpenCodePluginAtomically
      : writeOverlayOpenCodePluginAtomically
  write(configPath, updated)
}

export async function registerOpenCodeTuiPluginAsync(
  configDir: string,
  entry: string,
  ownership: 'canonical' | 'overlay'
): Promise<void> {
  let configPath = join(configDir, 'tui.json')
  let text = '{}\n'
  let configExists = false
  for (const name of ['tui.jsonc', 'tui.json']) {
    const candidate = join(configDir, name)
    try {
      text = await readFile(candidate, 'utf8')
      configPath = candidate
      configExists = true
      break
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
  }
  const sourceDir = configExists ? dirname(await realpath(configPath)) : configDir
  const updated = computeUpdatedOpenCodeTuiConfig(text, sourceDir, entry, ownership)
  if (updated === null) {
    return
  }
  const writeAsync =
    ownership === 'canonical'
      ? writeCanonicalOpenCodePluginAtomicallyAsync
      : writeOverlayOpenCodePluginAtomicallyAsync
  await writeAsync(configPath, updated)
}
