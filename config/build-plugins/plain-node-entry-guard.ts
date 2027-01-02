import { WORKER_THREAD_ENTRY_NAMES } from './worker-thread-entry-names'
import { CLI_MAIN_ENTRY_NAMES } from './cli-main-entry-names'

// A shared-chunk Electron import killed plain-Node daemons in v1.4.129-rc.1 (#7642).
// Scan every reachable fork/worker chunk for Electron requires; smoke-load daemon-entry to verify module resolution.

// Plain-Node processes and CLI modules cannot load Electron's API.
const PLAIN_NODE_ENTRY_NAMES = [
  'backend-entry',
  'browser-extension-native-host-supervisor-entry',
  'daemon-entry',
  'parcel-watcher-process-entry',
  'utility-worker-host-entry',
  'session-scanner-service-entry',
  'computer-sidecar',
  'wsl-transcript-fs-process-entry',
  'miod/miod-local-serve-selection-entry',
  // ELECTRON_RUN_AS_NODE plugin worker host; it now bundles sucrase for TypeScript workers.
  'plugin-host-entry',
  ...CLI_MAIN_ENTRY_NAMES
] as const

export const GUARDED_ENTRY_NAMES = [
  ...PLAIN_NODE_ENTRY_NAMES,
  ...WORKER_THREAD_ENTRY_NAMES
] as const

// Bound the wait for stderr to flush after exit; a grandchild inheriting stdio
// can hold the pipes open long after the child is gone.

// spawnSync timeout waits after SIGTERM; trapped signals can hang builds, so escalate asynchronously to SIGKILL.

// Smoke proves plain-Node graph resolution; static scan catches Electron leaks because dev node_modules can make require("electron") succeed.
