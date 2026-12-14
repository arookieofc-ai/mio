// Keep imports dependency-free for short-lived stop-completion commands.
export const MIOD_SHUTDOWN_DEADLINE_MS = 15_000
export const MIOD_DAEMON_RETIREMENT_TIMEOUT_MS = 5_000
export const MIOD_MANAGED_STOP_PREPARE_DEADLINE_MS = 2 * MIOD_DAEMON_RETIREMENT_TIMEOUT_MS

export const MIOD_STOP_COMPLETION_POLL_MS = 250
// Retirement precedes the shutdown deadline; budget for both plus polling slack.
export const MIOD_STOP_COMPLETION_BUDGET_MS =
  MIOD_MANAGED_STOP_PREPARE_DEADLINE_MS + MIOD_SHUTDOWN_DEADLINE_MS + 5_000
export const MIOD_STOP_COMPLETION_POLL_ATTEMPTS = Math.ceil(
  MIOD_STOP_COMPLETION_BUDGET_MS / MIOD_STOP_COMPLETION_POLL_MS
)
