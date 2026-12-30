import type { KeybindingActionId, KeybindingFileSnapshot } from '../../../keybindings/types'
import type {
  WarpThemeImportPreview,
  WarpThemeImportSource
} from '../../../terminal-themes/terminal-custom-themes'
import type { GlobalSettings } from '../../../settings/global-settings-types'
import type { SettingsFileStatus } from '../../../settings/settings-file/settings-file-types'
import type { AgentHookInstallStatus } from '../../../agent-hook-listener/configuration/agent-hook-types'
import type { AgentHookEdit } from '../../../agent-hook-listener/configuration/agent-hook-notice'
import type {
  TerminalConfigImportPreview,
  TerminalConfigImportSource
} from '../../../terminal/appearance/terminal-config-import-preview'
import type {
  OrcaImportApplyArgs,
  OrcaImportApplyResult,
  OrcaImportInspectArgs,
  OrcaImportPreview
} from '../../../orca-import/orca-import-types'

/** present is null for agents whose plugin loads at launch, so the saved choice is the state. */
export type AgentHookRowState = { agent: string; present: boolean | null }

export type SettingsApi = {
  get: () => Promise<GlobalSettings>
  /** Blocking IPC for startup decisions that cannot wait for hydration; call sparingly. */
  getSync: () => GlobalSettings | null
  set: (args: Partial<GlobalSettings>) => Promise<GlobalSettings>
  /** Desktop only: one row of the Agent status hooks list. */
  setAgentHookEnabled?: (args: AgentHookEdit) => Promise<AgentHookInstallStatus[]>
  getAgentHookRows?: (agents: string[]) => Promise<AgentHookRowState[]>
  /** A hook write settled, from any window, the CLI or startup; read the rows again. */
  onAgentHooksChanged?: (callback: () => void) => () => void
  setActiveRuntimeEnvironmentPreference: (args: {
    environmentId: string | null
  }) => Promise<GlobalSettings>
  updatePRBotAuthorOverride: (args: { author: string; isBot: boolean }) => Promise<GlobalSettings>
  listFonts: () => Promise<string[]>
  /** Desktop only: rereads settings.json. `create` makes the file when there is none. */
  getFileStatus?: (args?: { create?: boolean }) => Promise<SettingsFileStatus | null>
  /** Desktop only: another edit or a save result changed what settings.json holds. */
  onFileStatusChanged?: (callback: (status: SettingsFileStatus) => void) => () => void
  previewGhosttyImport: (
    source?: TerminalConfigImportSource
  ) => Promise<TerminalConfigImportPreview>
  previewKittyImport: (source?: TerminalConfigImportSource) => Promise<TerminalConfigImportPreview>
  previewWarpThemeImport: (source: WarpThemeImportSource) => Promise<WarpThemeImportPreview>
  inspectOrcaImport?: (args?: OrcaImportInspectArgs) => Promise<OrcaImportPreview>
  applyOrcaImport?: (args: OrcaImportApplyArgs) => Promise<OrcaImportApplyResult>
  onChanged: (callback: (updates: Partial<GlobalSettings>) => void) => () => void
}

export type KeybindingsApi = {
  get: () => Promise<KeybindingFileSnapshot>
  ensureFile: () => Promise<KeybindingFileSnapshot>
  setAction: (args: {
    actionId: KeybindingActionId
    bindings: string[] | null
  }) => Promise<KeybindingFileSnapshot>
  reload: () => Promise<KeybindingFileSnapshot>
  openFile: () => Promise<KeybindingFileSnapshot>
  revealFile: () => Promise<KeybindingFileSnapshot>
  onChanged: (callback: (snapshot: KeybindingFileSnapshot) => void) => () => void
}
