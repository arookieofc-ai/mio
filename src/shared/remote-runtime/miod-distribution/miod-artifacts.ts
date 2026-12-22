/** Build, hash and install probe share this manifest; order determines the hash. Keep erasable-only TypeScript:
 * Node build scripts import via type stripping, which rejects enums, namespaces and parameter properties. */
// Bun-era slots only: kept so a client can still launch one for rollback (design D7.1 R5).
export const MIOD_BUN_RUNTIME_FILENAME = 'bun-runtime'
export const MIOD_WINDOWS_BUN_RUNTIME_FILENAME = 'bun-runtime.exe'
export const MIOD_BUILD_TARGET_FILENAME = '.build-target'
export const MIOD_WINDOWS_PROCESS_TREE_FILENAME = 'windows-process-tree.node'
/** native/windows-security: secure-file ACLs without spawning icacls. */
export const MIOD_WINDOWS_SECURITY_FILENAME = 'windows-security.node'
/** native/windows-cli-launcher: cmd.exe and .ps1 shims cannot carry every argv intact. */
export const MIOD_WINDOWS_CLI_LAUNCHER_FILENAME = 'bin/mio.exe'
/** native/provider-exec: POSIX provider CLIs launch through it; there is no fallback launcher. */
export const MIOD_PROVIDER_EXEC_FILENAME = 'bin/mio-provider-exec'
/** Its path in a POSIX prebuild slot, compiled by the slot's own toolchain at its libc floor. */
export const MIOD_PROVIDER_EXEC_SLOT_FILE = 'provider-exec/mio-provider-exec'
/** native/worktree-cow-clone: APFS/FICLONE worktree copies; absence only selects the ordinary checkout path. */
export const MIOD_WORKTREE_COW_CLONE_FILENAME = 'bin/mio-worktree-cow-clone'
/** Its path in a POSIX prebuild slot, compiled by the slot's own toolchain at its libc floor. */
export const MIOD_WORKTREE_COW_CLONE_SLOT_FILE = 'worktree-cow-clone/mio-worktree-cow-clone'
/** native/process-query-macos: out-of-process Darwin process reader; only darwin slots ship it. */
export const MIOD_PROCESS_QUERY_FILENAME = 'bin/mio-process-query'
/** Its path in a darwin prebuild slot, compiled by the host clang at the macOS floor. */
export const MIOD_PROCESS_QUERY_SLOT_FILE = 'process-query/mio-process-query'

/** Files every install path must mark executable; SFTP and plain copies drop the mode. */
export function isMiodExecutableArtifact(filename: string): boolean {
  return /(?:^|\/)(?:rg|spawn-helper|mio-provider-exec|mio-worktree-cow-clone|mio-process-query|journal-file-lock)$/.test(
    filename
  )
}

export function miodBunRuntimeFilename(target: string): string {
  return isWindowsTarget(target) ? MIOD_WINDOWS_BUN_RUNTIME_FILENAME : MIOD_BUN_RUNTIME_FILENAME
}

function isWindowsTarget(target: string): boolean {
  return target === 'win32' || target.startsWith('win32-')
}

/** A Node slot's server target (e.g. linux-x64-musl); `.build-target` would mark it as Bun. */
export const MIOD_SERVER_TARGET_FILENAME = '.server-target'

/** The pinned Node executableSha256 enters the version hash here. Never ship .build-target in Node slots:
 * Bun-era selectors exit 78 without bun-runtime (design D7.1 R5). */
export const MIOD_NODE_RUNTIME_MARKER_FILENAME = '.runtime-node'
/** Beside the slot dirs and shared across Mio versions (design D2): `runtimes/node-<sha256>/bin/node`. */
export const MIOD_RUNTIMES_DIRNAME = 'runtimes'
export const MIOD_NODE_RUNTIME_DIR_PREFIX = 'node-'
export const MIOD_NODE_RUNTIME_POSIX_EXECUTABLE = 'bin/node'
// Upstream's own name and layout: renaming node.exe is the masquerading pattern EDR scores.
export const MIOD_NODE_RUNTIME_WINDOWS_EXECUTABLE = 'node.exe'

export function miodNodeRuntimeExecutable(target: string): string {
  return isWindowsTarget(target)
    ? MIOD_NODE_RUNTIME_WINDOWS_EXECUTABLE
    : MIOD_NODE_RUNTIME_POSIX_EXECUTABLE
}

/** Slot-relative path segments of the runtime a slot's marker names. */
export function miodNodeRuntimeRelativePath(target: string, executableSha256: string): string[] {
  return [
    '..',
    MIOD_RUNTIMES_DIRNAME,
    `${MIOD_NODE_RUNTIME_DIR_PREFIX}${executableSha256}`,
    ...miodNodeRuntimeExecutable(target).split('/')
  ]
}

export const MIOD_NODE_PTY_DIR = 'node_modules/node-pty'
export const MIOD_CLI_ENTRY_FILENAME = 'out/cli/index.js'
export const MIOD_CLI_PACKAGE_FILENAME = 'out/package.json'
// Test files and sources stay out; these are every module the runtime path requires.
export const MIOD_NODE_PTY_JS_ARTIFACTS = [
  'package.json',
  'lib/conpty_console_list_agent.js',
  'lib/eventEmitter2.js',
  'lib/index.js',
  'lib/interfaces.js',
  'lib/shared/conout.js',
  'lib/terminal.js',
  'lib/types.js',
  'lib/unixTerminal.js',
  'lib/utils.js',
  'lib/windowsConoutConnection.js',
  'lib/windowsPtyAgent.js',
  'lib/windowsTerminal.js',
  'lib/worker/conoutSocketWorker.js'
].map((file) => `${MIOD_NODE_PTY_DIR}/${file}`)

/** The prebuild slot's files (config/scripts/miod-prebuild-slot-contents.mjs), relative to build/Release. */
export function miodNodePtySlotFiles(target: string): string[] {
  if (isWindowsTarget(target)) {
    return [
      'journal-file-lock.exe',
      'conpty.node',
      'conpty_console_list.node',
      'conpty/conpty.dll',
      'conpty/OpenConsole.exe',
      // node-pty's winpty backend, which it selects below Windows build 18309.
      'pty.node',
      'winpty.dll',
      'winpty-agent.exe'
    ]
  }
  return target.startsWith('darwin-')
    ? ['journal-file-lock', 'pty.node', 'spawn-helper']
    : ['journal-file-lock', 'pty.node']
}

export function miodNodePtyNativeArtifacts(target: string): string[] {
  return miodNodePtySlotFiles(target).map((file) => `${MIOD_NODE_PTY_DIR}/build/Release/${file}`)
}

export const MIOD_PARCEL_WATCHER_ENTRY = 'node_modules/@parcel/watcher/index.js'
export const MIOD_PARCEL_WATCHER_NATIVE = 'node_modules/@parcel/watcher/watcher.node'
export const MIOD_EMOJI_SHORTCODE_DATASET =
  'node_modules/emojibase-data/en/shortcodes/emojibase.json'
// linear-sdk.ts loads it through createRequire, which the server bundle cannot follow.
export const MIOD_LINEAR_SDK_ENTRY = 'node_modules/@linear/sdk/index.js'

export const MIOD_VERSION = '0.1.0'
export const MIOD_LAUNCHER_FILENAME = 'miod.js'
export const MIOD_SERVER_ENTRY_FILENAME = 'miod-server.js'
export const MIOD_STARTUP_PREFLIGHT_ENTRY = 'miod-startup-preflight-entry.js'

// Equals FOREIGN_SQLITE_READER_ENTRY_FILENAME; that module is not loadable under type stripping.
export const MIOD_FOREIGN_SQLITE_READER_ENTRY = 'foreign-sqlite-reader-entry.js'
/** Worker thread that runs workspace port detection's probe commands off the event loop. */
export const MIOD_PORT_SCAN_COMMAND_WORKER_ENTRY = 'port-scan-command-worker-entry.js'
// Equals AI_VAULT_SERVICE_ENTRY_FILENAME: the forked child that lists agent sessions.
export const MIOD_SESSION_SCANNER_SERVICE_ENTRY = 'session-scanner-service-entry.js'
/** Worker thread SessionSearchWorkerClient loads; without it remote session search is unavailable. */
export const MIOD_SESSION_SEARCH_WORKER_ENTRY = 'session-search-worker-entry.js'
// Equals COMPUTER_SIDECAR_ENTRY_FILENAME, and the desktop's out/main entry name.
export const MIOD_COMPUTER_SIDECAR_ENTRY = 'computer-sidecar.js'
/** Plain scripts, one copy for every target: each platform's sidecar runs only its own. */
export const MIOD_COMPUTER_USE_RUNTIME_ARTIFACTS = [
  'computer-use-linux/runtime.py',
  'computer-use-windows/runtime.ps1'
] as const

// Kept here because build-miod.mjs imports this manifest directly under Node type stripping.
export const MIOD_RIPGREP_ARTIFACTS = [
  'ripgrep/linux-x64/rg',
  'ripgrep/linux-arm64/rg',
  'ripgrep/darwin-x64/rg',
  'ripgrep/darwin-arm64/rg',
  'ripgrep/win32-x64/rg.exe',
  'ripgrep/win32-arm64/rg.exe'
] as const

/** Only the target's own ripgrep ships (design D2); both libcs share one static build. */
export function miodRipgrepArtifact(target: string): string {
  const [platform, arch] = target.split('-')
  const artifact = MIOD_RIPGREP_ARTIFACTS.find((candidate) =>
    candidate.startsWith(`ripgrep/${platform}-${arch}/`)
  )
  if (!artifact) {
    throw new Error(`miod ships no ripgrep for ${target}`)
  }
  return artifact
}

/** Packaging-only references; deployed slots still contain their own verified binary. */
export function miodTemplatePackagedRipgrep(
  schemaVersion: number,
  target: string,
  reference: unknown
): string | null {
  if (reference === undefined) {
    return null
  }
  if (schemaVersion !== 4 || reference !== true || target.startsWith('darwin-')) {
    throw new Error(`Invalid packaged ripgrep reference for ${target}`)
  }
  return miodRipgrepArtifact(target)
}

export const MIOD_RIPGREP_LICENSE_ARTIFACTS = [
  'ripgrep/licenses/JEMALLOC-COPYING',
  'ripgrep/licenses/LICENSE-MIT',
  'ripgrep/licenses/LLVM-LIBUNWIND-LICENSE.TXT',
  'ripgrep/licenses/MUSL-COPYRIGHT',
  'ripgrep/licenses/PCRE2-LICENCE.md',
  'ripgrep/licenses/README.md',
  'ripgrep/licenses/RUST-CRATE-NOTICES.txt',
  'ripgrep/licenses/SLJIT-LICENSE',
  'ripgrep/licenses/UNLICENSE'
] as const

/** The skill plugin native-chat agents load by path; mirrors resources/native-chat-visuals. */
export const MIOD_NATIVE_CHAT_VISUALS_ARTIFACTS = [
  'native-chat-visuals/.claude-plugin/plugin.json',
  'native-chat-visuals/skills/mio-chat-visuals/SKILL.md'
] as const

/** Phones load this page via mobileWeb.bundle.*; its content-addressed assets are listed only in the manifest. */
export const MIOD_MOBILE_WEB_DIR = 'out/mobile-web'
export const MIOD_MOBILE_WEB_MANIFEST = `${MIOD_MOBILE_WEB_DIR}/manifest.json`

// Mirrors manifest-contract ASSET_PATH_PATTERN; cannot import under type stripping.
const MOBILE_WEB_ASSET_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/

/** A bundle-relative asset path that stays inside the page directory. */
export function isMiodMobileWebAssetPath(path: string): boolean {
  return (
    MOBILE_WEB_ASSET_PATH.test(path) &&
    !path.split('/').some((segment) => segment === '.' || segment === '..')
  )
}

/** Slot paths of every asset `manifestText` lists, their brotli copies and the host-only catalogs, sorted; throws rather than ship a partial page. */
export function miodMobileWebAssetFilenames(manifestText: string): string[] {
  const manifest: unknown = JSON.parse(manifestText)
  const assets =
    manifest && typeof manifest === 'object' && 'assets' in manifest ? manifest.assets : undefined
  if (!Array.isArray(assets) || assets.length === 0) {
    throw new Error(`${MIOD_MOBILE_WEB_MANIFEST} lists no assets`)
  }
  const catalogs =
    manifest && typeof manifest === 'object' && 'catalogs' in manifest ? manifest.catalogs : []
  if (!Array.isArray(catalogs)) {
    throw new Error(`${MIOD_MOBILE_WEB_MANIFEST} catalogs is not a list`)
  }
  const filenames = [...assets, ...catalogs].flatMap((asset: unknown) => {
    const entry = asset && typeof asset === 'object' ? asset : {}
    const path = 'path' in entry ? entry.path : undefined
    if (typeof path !== 'string' || !isMiodMobileWebAssetPath(path)) {
      throw new Error(`${MIOD_MOBILE_WEB_MANIFEST} names an unsafe asset path: ${String(path)}`)
    }
    const slotPath = `${MIOD_MOBILE_WEB_DIR}/${path}`
    // The asset's brotli copy, served to phones that inflate it; mirrors mobileWebBundleBrotliPath.
    return 'brotliByteLength' in entry ? [slotPath, `${slotPath}.br`] : [slotPath]
  })
  return filenames.sort(compareCodeUnits)
}

/** Code-unit order: page asset lists feed the install hash, so they must not depend on locale. */
export function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export type MiodArtifact = {
  filename: string
  /** Missing optional agent-browser means no headless browser, not a torn install; the remote probe must allow it. */
  optional?: boolean
}

export const MIOD_ARTIFACTS: readonly MiodArtifact[] = [
  { filename: MIOD_CLI_ENTRY_FILENAME },
  { filename: MIOD_CLI_PACKAGE_FILENAME },
  { filename: MIOD_LAUNCHER_FILENAME },
  { filename: MIOD_SERVER_ENTRY_FILENAME },
  { filename: MIOD_STARTUP_PREFLIGHT_ENTRY },
  // Forked so a native @parcel/watcher fault kills the child, not the server.
  { filename: 'parcel-watcher-process-entry.js' },
  // Forked so PTYs outlive the runtime process; its absence makes every restart destructive.
  { filename: 'daemon-entry.js' },
  { filename: 'runtime-environment-store-worker-entry.js' },
  { filename: 'profile-state-writer-worker-entry.js' },
  { filename: 'profile-state-backup-worker-entry.js' },
  { filename: 'command-path-directory-worker-entry.js' },
  // Worker thread that reads other apps' SQLite (the OpenCode binder and history) off the event loop.
  { filename: MIOD_FOREIGN_SQLITE_READER_ENTRY },
  { filename: 'journal-sql-worker-entry.js' },
  { filename: 'journal-sql-reader-entry.js' },
  // Terminal agent identity SQL runs in this worker thread, off the hook server's loop.
  { filename: 'agent-identity-worker-entry.js' },
  // Bot stores' SQL (items) runs in this worker thread, off the event loop.
  { filename: 'bots-db-worker-entry.js' },
  // Codex launch trust grants edit configs and the ownership ledger in this worker thread.
  { filename: 'codex-project-trust-worker-entry.js' },
  // Orchestration read queries (connector worker activity) run in this worker thread, off the event loop.
  { filename: 'orchestration-reader-entry.js' },
  { filename: 'pipeline-writer-entry.js' },
  // Observability Issue/PR trace ledger SQL runs in this worker thread, off the event loop.
  { filename: 'trace-ledger-worker-entry.js' },
  { filename: MIOD_PORT_SCAN_COMMAND_WORKER_ENTRY },
  // Forked so transcript parsing stays off the server's event loop.
  { filename: MIOD_SESSION_SCANNER_SERVICE_ENTRY },
  // Session search queries run in a worker thread, also off the event loop.
  { filename: MIOD_SESSION_SEARCH_WORKER_ENTRY },
  // Account worker threads keep CLI probes and Claude setup off the event loop.
  { filename: 'worker-thread-child-process-entry.js' },
  { filename: 'claude-profile-setup-worker-entry.js' },
  // Claude fork and rewind copy a transcript in a worker thread, off the event loop.
  { filename: 'claude-conversation-fork-worker-entry.js' },
  // Stats & Usage scans this host's agent transcripts in a worker thread, off the event loop.
  { filename: 'usage-scan-worker-entry.js' },
  // Dictation loads the recognizer named by mio serve (#31174).
  { filename: 'stt-worker.js' },
  // Reads a Drive PDF's text off the event loop for `mio drive read`.
  { filename: 'google-pdf-text-worker-entry.js' },
  // The forked computer sidecar finds platform runtimes beside itself (#31777).
  { filename: MIOD_COMPUTER_SIDECAR_ENTRY },
  ...MIOD_COMPUTER_USE_RUNTIME_ARTIFACTS.map((filename) => ({ filename })),
  // Target-specific even when the JavaScript bundle is shared across packaged slots.
  { filename: MIOD_SERVER_TARGET_FILENAME },
  // miod never depends on a host runtime or host-installed native module.
  { filename: MIOD_NODE_RUNTIME_MARKER_FILENAME },
  { filename: MIOD_PARCEL_WATCHER_ENTRY },
  { filename: MIOD_PARCEL_WATCHER_NATIVE },
  { filename: MIOD_EMOJI_SHORTCODE_DATASET },
  { filename: MIOD_LINEAR_SDK_ENTRY },
  ...MIOD_NODE_PTY_JS_ARTIFACTS.map((filename) => ({ filename })),
  ...MIOD_RIPGREP_LICENSE_ARTIFACTS.map((filename) => ({ filename })),
  ...MIOD_NATIVE_CHAT_VISUALS_ARTIFACTS.map((filename) => ({ filename })),
  // Missing page suppresses mobileWeb.bundle.v1, leaving paired phones without a page.
  { filename: MIOD_MOBILE_WEB_MANIFEST }
]

/** Written after the artifacts, so it is never an input to its own hash. */
export const MIOD_VERSION_FILENAME = '.version'
export const MIOD_TEMPLATE_MANIFEST_FILENAME = 'miod-template.json'
export const MIOD_TEMPLATE_TARGETS_DIR = 'targets'

/** Written last by the installer; its absence means a torn install. */
export const MIOD_INSTALL_COMPLETE_FILENAME = '.install-complete'

/** Slot files in hash order for <os>-<arch>[-<libc>]; mobileWebAssets comes from the slot’s own page manifest. */
export function miodArtifactFilenames(
  target: string,
  mobileWebAssets: readonly string[]
): string[] {
  const filenames = MIOD_ARTIFACTS.filter((artifact) => !artifact.optional).map(
    (artifact) => artifact.filename
  )
  filenames.push(...miodNodePtyNativeArtifacts(target), miodRipgrepArtifact(target))
  if (isWindowsTarget(target)) {
    filenames.push(
      MIOD_WINDOWS_PROCESS_TREE_FILENAME,
      MIOD_WINDOWS_SECURITY_FILENAME,
      MIOD_WINDOWS_CLI_LAUNCHER_FILENAME
    )
  } else {
    filenames.push(MIOD_PROVIDER_EXEC_FILENAME, MIOD_WORKTREE_COW_CLONE_FILENAME)
    if (target.startsWith('darwin-')) {
      filenames.push(MIOD_PROCESS_QUERY_FILENAME)
    }
  }
  filenames.push(...mobileWebAssets)
  return filenames
}

/** Files shared by every template target; the rest live under `targets/<target>/`. */
export function miodTemplateCommonFilenames(mobileWebAssets: readonly string[]): string[] {
  const filenames = MIOD_ARTIFACTS.filter(
    (artifact) =>
      !artifact.optional &&
      artifact.filename !== MIOD_SERVER_TARGET_FILENAME &&
      artifact.filename !== MIOD_NODE_RUNTIME_MARKER_FILENAME &&
      artifact.filename !== MIOD_PARCEL_WATCHER_NATIVE
  ).map((artifact) => artifact.filename)
  filenames.push(...mobileWebAssets)
  return filenames
}

/** Files stored under the template's `targets/<target>/`, at their slot-relative paths. */
export function miodTemplateTargetFilenames(target: string): string[] {
  const common = new Set(miodTemplateCommonFilenames([]))
  return miodArtifactFilenames(target, []).filter((filename) => !common.has(filename))
}
