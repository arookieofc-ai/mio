// Inline OpenCode auth captured for managed launches: bounded baselines keyed by reference,
// so copies of one overlay restore only for the selections this service made.
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { isPathInsideOrEqual } from '../../shared/file-access/cross-platform-path'
import {
  isNativeCliAccountProvider,
  nativeCliHome,
  type ManagedDataAccountProvider
} from '../../shared/agent-accounts/managed-account-types'
import {
  captureManagedDataAccountOriginalEnvironment,
  restoreManagedDataAccountEnvironment
} from '../../shared/agent-launch/environment/managed-data-account-environment'

const MAX_INLINE_AUTH_BASELINES = 64
const MAX_INLINE_AUTH_BYTES = 64 * 1024

type InlineAuthBaseline = { value: string; selections: Set<string> }

export function accountDataEnvironment(
  provider: ManagedDataAccountProvider,
  directory: string,
  joinPath = join
): Record<string, string> {
  if (provider === 'gemini') {
    return { GEMINI_CLI_HOME: joinPath(directory, 'data') }
  }
  if (isNativeCliAccountProvider(provider)) {
    return { [nativeCliHome[provider]]: joinPath(directory, 'home') }
  }
  return {
    XDG_DATA_HOME: joinPath(directory, 'data'),
    XDG_STATE_HOME: joinPath(directory, 'state'),
    ...(provider === 'opencode' ? { OPENCODE_DB: 'opencode.db', OPENCODE_AUTH_CONTENT: '' } : {})
  }
}

export class ManagedDataAccountInlineAuthBaselines {
  private readonly baselines = new Map<string, InlineAuthBaseline>()

  constructor(private readonly root: string) {}

  captureOriginalEnvironment(
    environment: Record<string, string>,
    selected: Record<string, string>
  ): void {
    const value = environment.OPENCODE_AUTH_CONTENT
    let reference: string | undefined
    if (value && selected.OPENCODE_AUTH_CONTENT === '') {
      const selection = JSON.stringify([selected.XDG_DATA_HOME, selected.XDG_STATE_HOME])
      reference = this.admit(value, selection)
    }
    captureManagedDataAccountOriginalEnvironment(environment, reference)
  }

  restoreOriginalEnvironment(environment: Record<string, string | undefined>): void {
    // Restoring copied references requires the original overlay captured by this service.
    const selection = JSON.stringify([
      environment.MIO_DATA_ACCOUNT_DATA_HOME,
      environment.MIO_DATA_ACCOUNT_STATE_HOME
    ])
    const ownsSelection =
      environment.MIO_DATA_ACCOUNT_PROVIDER === 'opencode' &&
      environment.OPENCODE_AUTH_CONTENT === '' &&
      environment.OPENCODE_DB === 'opencode.db' &&
      environment.XDG_DATA_HOME === environment.MIO_DATA_ACCOUNT_DATA_HOME &&
      environment.XDG_STATE_HOME === environment.MIO_DATA_ACCOUNT_STATE_HOME
    restoreManagedDataAccountEnvironment(environment, true, (reference) => {
      return ownsSelection ? this.read(reference, selection) : undefined
    })
    // ACP children lose the terminal markers. Never inherit another profile's config as a baseline.
    const config = environment.OPENCODE_CONFIG
    if (config && isPathInsideOrEqual(join(this.root, 'opencode'), config)) {
      delete environment.OPENCODE_CONFIG
      const overlay = accountDataEnvironment('opencode', dirname(config))
      for (const [key, value] of Object.entries(overlay)) {
        if (environment[key] === value) {
          delete environment[key]
        }
      }
    }
  }

  /** The reference a launch environment carries for `value`, bounded per baseline and overall. */
  private admit(value: string, selection: string): string {
    if (Buffer.byteLength(value, 'utf8') > MAX_INLINE_AUTH_BYTES) {
      throw new Error('Inline authentication exceeds the managed launch limit.')
    }
    const existing = [...this.baselines].find(([, entry]) => entry.value === value)
    if (existing) {
      const [id, entry] = existing
      if (!entry.selections.has(selection) && entry.selections.size >= MAX_INLINE_AUTH_BASELINES) {
        throw new Error('Managed inline authentication context limit reached.')
      }
      entry.selections.add(selection)
      return id
    }
    if (this.baselines.size >= MAX_INLINE_AUTH_BASELINES) {
      throw new Error('Managed inline authentication baseline limit reached.')
    }
    const reference = randomUUID()
    this.baselines.set(reference, { value, selections: new Set([selection]) })
    return reference
  }

  /** The baseline's inline auth for one selection; undefined when another service owns it. */
  private read(reference: string, selection: string): string | undefined {
    const baseline = this.baselines.get(reference)
    return baseline?.selections.has(selection) ? baseline.value : undefined
  }

  clear(): void {
    this.baselines.clear()
  }
}
