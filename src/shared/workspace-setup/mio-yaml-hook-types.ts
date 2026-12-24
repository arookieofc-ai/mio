export type SetupRunPolicy = 'ask' | 'run-by-default' | 'skip-by-default'
export type SetupAgentStartupPolicy = 'start-immediately' | 'wait-for-setup'
export type HookCommandSourcePolicy = 'shared-only' | 'local-only' | 'run-both'

export type MioHooks = {
  scripts: {
    setup?: string // Runs after worktree is created
    archive?: string // Runs before worktree is archived
  }
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
  issueCommand?: string // Shared default command for linked GitHub issues
  defaultTabs?: MioDefaultTabTemplate[] // Terminal tabs to create once for a new worktree
  environmentRecipes?: MioVmRecipe[] // Project-scoped per-workspace environment recipes
  environmentRecipeDiagnostics?: MioVmRecipeDiagnostic[] // Non-fatal validation issues from environmentRecipes
  worktree?: MioWorktreeDefaults // Project-scoped defaults applied when a worktree is created
}

export type MioWorktreeDefaults = {
  // Share large rebuildable directories such as node_modules across worktrees instead of copying installs.
  sharedDirectories?: string[]
}

export type MioDefaultTabTemplate = {
  title?: string
  color?: string
  command?: string
}

export type EphemeralVmCheckoutMode = 'mio-worktree' | 'provisioned-root'

export type MioVmRecipe = {
  id: string
  name: string
  create: string
  checkoutMode?: EphemeralVmCheckoutMode
  description?: string
  suspend?: string
  resume?: string
  destroy?: string
  destroyDisabled?: boolean
  // Per-mode wall-clock limits; mio.yaml accepts one number for every mode or a per-mode map.
  timeoutSeconds?: MioVmRecipeTimeoutSeconds
  // Opt-in allowlist of Mio's environment variables the scripts receive (plus a safe base set).
  // Omitted means scripts inherit the full environment.
  passEnv?: string[]
}

export type MioVmRecipeLifecycleMode = 'create' | 'suspend' | 'resume' | 'destroy'

export type MioVmRecipeTimeoutSeconds = Partial<Record<MioVmRecipeLifecycleMode, number>>

export type MioVmRecipeDiagnostic = {
  index: number
  field?: string
  message: string
}

export type RepoHookSettings = {
  // Retain the old hook-UI mode so persisted state reads without migration.
  mode: 'auto' | 'override'
  setupRunPolicy?: SetupRunPolicy
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
  commandSourcePolicy?: HookCommandSourcePolicy
  scripts: {
    setup: string
    devcontainerCommands?: string[]
    archive: string
  }
}

export type PersistedTrustedMioHookEntry = {
  contentHash: string
  approvedAt: number
  /** Earlier approvals, newest first, so switching between branches' scripts doesn't re-prompt. */
  previousContentHashes?: string[]
}

export type PersistedTrustedMioHookRepo = {
  all?: {
    approvedAt: number
  }
  setup?: PersistedTrustedMioHookEntry
  archive?: PersistedTrustedMioHookEntry
  issueCommand?: PersistedTrustedMioHookEntry
  vmRecipe?: PersistedTrustedMioHookEntry
}

export type PersistedTrustedMioHooks = Record<string, PersistedTrustedMioHookRepo>
