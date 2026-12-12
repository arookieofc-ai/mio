import { exactError } from './exact-rate-limit-error'
import type { RateLimitKnownError } from './rate-limit-user-facing-error-types'

export const KNOWN_RATE_LIMIT_ERRORS_B: RateLimitKnownError[] = [
  exactError(
    'auto.lib.rateLimits.errors.claudeRateLimited',
    'Claude usage is rate limited right now.'
  ),
  exactError(
    'auto.lib.rateLimits.errors.claudeUsageUnavailable',
    'Claude usage is unavailable right now.'
  ),
  exactError(
    'auto.lib.rateLimits.errors.claudeOauthTokenUnavailable',
    'Claude OAuth access token unavailable'
  ),
  exactError(
    'auto.lib.rateLimits.errors.claudeKeychainUnavailable',
    'Claude Keychain credentials unavailable'
  ),
  exactError(
    'auto.lib.rateLimits.errors.claudePlanUsageUnavailable',
    'Claude plan usage is unavailable for this Claude CLI session.'
  ),
  exactError('auto.lib.rateLimits.errors.waitingForClaudeSession', 'Waiting for Claude session'),
  {
    test: /^WSL Claude config unavailable for (.+)$/i,
    key: 'auto.lib.rateLimits.errors.wslClaudeConfigUnavailable',
    fallback: 'WSL Claude config unavailable for {{distro}}',
    vars: (m) => ({ distro: m[1] ?? '' })
  },
  exactError('auto.lib.rateLimits.errors.noCredentials', 'No credentials'),
  exactError('auto.lib.rateLimits.errors.fetchAborted', 'Rate-limit fetch aborted'),
  exactError('auto.lib.rateLimits.errors.failedToLoadUsage', 'Failed to load usage data'),
  exactError(
    'auto.lib.rateLimits.errors.ptyUsageTimeout',
    'PTY timeout — /usage panel did not render'
  ),
  exactError(
    'auto.lib.rateLimits.errors.cliExitedBeforeUsage',
    'CLI exited before /usage rendered'
  ),
  exactError(
    'auto.lib.rateLimits.errors.cliExitedBeforeStatus',
    'CLI exited before status was available'
  ),
  {
    test: /^MiniMax usage fetch failed \((\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.minimaxUsageFetchFailed',
    fallback: 'MiniMax usage fetch failed ({{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  exactError('auto.lib.rateLimits.errors.minimaxReturnedError', 'MiniMax returned an error'),
  exactError(
    'auto.lib.rateLimits.errors.minimaxInvalidUsageResponse',
    'Invalid MiniMax usage response'
  ),
  exactError('auto.lib.rateLimits.errors.minimaxUnknownUsageError', 'Unknown MiniMax usage error'),
  exactError(
    'auto.lib.rateLimits.errors.kimiCredentialsUnreadable',
    'Unable to read Kimi credentials'
  ),
  exactError('auto.lib.rateLimits.errors.kimiUsageRequestFailed', 'Kimi usage request failed'),
  exactError('auto.lib.rateLimits.errors.grokUsageRequestFailed', 'Grok usage request failed'),
  exactError('auto.lib.rateLimits.errors.rpcTimeout', 'RPC timeout'),
  exactError('auto.lib.rateLimits.errors.rpcFailed', 'RPC failed'),
  exactError('auto.lib.rateLimits.errors.signInWithChatgpt', 'Sign in with ChatGPT'),
  exactError('auto.lib.rateLimits.errors.codexCliNotFound', 'Codex CLI not found'),
  exactError(
    'auto.lib.rateLimits.errors.codexCliCannotRun',
    'Codex CLI found but could not run — Node.js may not be in your PATH'
  ),
  exactError('auto.lib.rateLimits.errors.rpcProcessExited', 'RPC process exited unexpectedly'),
  exactError('auto.lib.rateLimits.errors.ptyTimeout', 'PTY timeout'),
  exactError('auto.lib.rateLimits.errors.failedToParseCliOutput', 'Failed to parse CLI output'),
  exactError(
    'auto.lib.rateLimits.errors.codexSignInCheckTimeout',
    'Timed out while checking Codex sign-in status'
  ),
  exactError(
    'auto.lib.rateLimits.errors.codexSignInStatusUnavailable',
    'Codex sign-in status is unavailable'
  ),
  {
    test: /^Codex reset failed: HTTP (\d+)$/i,
    key: 'auto.lib.rateLimits.errors.codexResetFailedHttp',
    fallback: 'Codex reset failed: HTTP {{status}}',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  {
    test: /^Unknown Codex reset outcome:/i,
    key: 'auto.lib.rateLimits.errors.codexResetUnknownOutcome',
    fallback: 'Unknown Codex reset outcome'
  },
  exactError(
    'auto.lib.rateLimits.errors.codexResetIdempotencyRequired',
    'Codex reset idempotency key is required'
  ),
  exactError(
    'auto.lib.rateLimits.errors.noSubscriptionApiKeyBilling',
    'No subscription plan — API key billing'
  ),
  exactError(
    'auto.lib.rateLimits.errors.claudeWaitingCredentialRotate',
    'Claude usage refresh is waiting for the live Claude terminal to rotate its credentials.'
  ),
  exactError('auto.lib.rateLimits.errors.unknown', 'Unknown error')
]
