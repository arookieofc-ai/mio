import { findSqliteRuntimeTests } from './vitest-sqlite-runtime-scan.mjs'

// SQLite publication, native bindings, worker IPC, socket liveness, and V8 retention use Node.
const NODE_RUNTIME_INCLUDE = [
  // The hook fixture launches process.execPath to exercise Node's stdin and HTTP behavior.
  'src/main/antigravity/windows-hook-json-post.test.ts',
  // The MCP integration tests exercise Node's stdio backpressure and process lifetime.
  'src/main/mcp-servers/shared-process/child-stdio-mcp-transport.test.ts',
  'src/main/mcp-servers/shared-process/shared-mcp-processes.test.ts',
  // Windows directory deletion exercises libuv's native watcher.
  'src/main/runtime/files/watch/windows-file-watch.win32.test.ts',
  // Bun on Windows can stall between the trust worker fixture's queued setImmediate callbacks.
  ...(process.platform === 'win32'
    ? ['src/main/codex/trust/project-trust/codex-project-trust-ownership.test.ts']
    : []),
  // Exercises a real peer reset through Node's native Socket.setTypeOfService.
  // The Node host closes only its own copy of a shared socket; Bun's destroy shuts it down.
  'config/scripts/ci/workflow-contracts/cloud-security-history-workflow.test.mjs',
  'tests/e2e/agents/settings/cursor-quota-transport.unit.test.ts',
  // The parse cache persists through node:sqlite.
  'src/main/ai-vault/parse-cache/session-parse-cache-persistence.test.ts',
  // The relay's backpressure rides on Node's fetch; Bun's fetch reads a body ahead of its reader.
  'src/main/bots/tool-relay/bot-tool-relay.test.ts',
  'src/renderer/src/components/terminal-pane/pty-transport/input/pty-input-write-queue.test.ts',
  // Node ws honors options.agent (matching Electron main and miod); Bun's built-in ws ignores agent.
  'src/shared/network/websocket/env-proxy-websocket-agent.test.ts',
  // Asserts payloads are collected; Bun's GC scans the stack conservatively and may keep one alive.
  // Asserts an observer survives a forced collection; conservative retention would hide a lost one.
  'config/scripts/test-runtime/dom/happy-dom-mutation-observer-retention.test.ts',
  // These reach Node SQLite through a shared helper or a dynamic import, which the scan skips.

  'src/cli/**/*.test.ts',
  'src/main/persistence/**/*.test.ts',
  'src/main/persistence*.test.ts',
  'src/main/sqlite/**/*.test.ts',
  'src/main/mio-profiles/**/*.test.ts',
  'src/main/managed-data-accounts/**/*.test.ts',
  'src/**/*.node-pty.test.ts',
  'src/**/node-pty-*.test.ts',
  'src/**/*.live-shell.test.ts',
  'src/**/*real-pty*.test.ts',
  'src/**/*-native.test.ts',
  'src/**/*retention*.test.ts',
  'src/**/*lifetime*.test.ts',
  'src/**/*memory*.test.ts',
  'src/**/*allocation*.test.ts',
  'src/**/*expiry*.test.ts',
  // Worker TypeScript loads through node:module registerHooks, which Bun lacks.
  // Reconciliation loads the real native Parcel watcher; Bun can abort on Linux ARM.
  // Asserts Node's spawn-failure close signal and that a dead worker closes its children's pipes.
  // The admitted-kill proof observes taskkill through Node's diagnostics_channel feed, which Bun never emits.
  'src/main/git/worktrees/removal/worktree-removal-real-git.test.ts',
  'src/main/foreign-sqlite-readers/**/*.test.ts',
  'src/shared/workspace-session/workspace-session-salvage.test.ts',
  'src/main/native-chat/paste-files/native-chat-paste-files.test.ts',
  'src/main/native-chat/agent-session-journal/**/*.test.ts',
  'src/main/runtime/rpc/methods/structured-sessions/attachments/structured-agent-session-visual.test.ts',
  // Bun resolves 'ws' to its built-in client, which bypasses the patched package.
  'config/scripts/desktop-distribution/runtime-verification/process-host-dev-rebuild.test.ts',
  'config/scripts/test-runtime/node-worker/vitest-node-runtime-pool.test.ts',
  // Reopen WAL-backed row caches read-only, which Bun on macOS cannot.
  'tests/e2e/desktop/electron-fixtures/persisted-profile-state.unit.test.ts',
  // userInfo().homedir is the token profile dir only under Node; Bun follows USERPROFILE.
  'config/scripts/test-runtime/environment/vitest-real-agent-home-write-guard.test.ts'
]

/** `filters` limits the SQLite import scan to the tests a filtered CLI run can select. */
export function getNodeRuntimeInclude({ filters } = {}) {
  return [...NODE_RUNTIME_INCLUDE, ...findSqliteRuntimeTests({ filters })]
}
