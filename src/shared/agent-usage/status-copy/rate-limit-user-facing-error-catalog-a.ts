import { exactError } from './exact-rate-limit-error'
import type { RateLimitKnownError } from './rate-limit-user-facing-error-types'

export const KNOWN_RATE_LIMIT_ERRORS_A: RateLimitKnownError[] = [
  exactError(
    'auto.lib.rateLimits.errors.sessionCookieNotConfigured',
    'Session cookie not configured'
  ),
  exactError(
    'auto.lib.rateLimits.errors.opencodeNoAuthCookie',
    'No auth cookie found — paste the full Cookie header from opencode.ai DevTools'
  ),
  exactError(
    'auto.lib.rateLimits.errors.opencodeNoWorkspaceId',
    'No workspace ID found — set a Workspace ID override in settings'
  ),
  {
    test: /^No workspace ID found\b/i,
    key: 'auto.lib.rateLimits.errors.opencodeNoWorkspaceIdShort',
    fallback: 'No workspace ID found'
  },
  {
    test: /^Workspaces fetch failed \((\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.workspacesFetchFailed',
    fallback: 'Workspaces fetch failed ({{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  {
    test: /^Usage page fetch failed \((\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.usagePageFetchFailed',
    fallback: 'Usage page fetch failed ({{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  exactError(
    'auto.lib.rateLimits.errors.couldNotParseUsagePage',
    'Could not parse usage data from page'
  ),
  exactError(
    'auto.lib.rateLimits.errors.couldNotParseUsageAnyWorkspace',
    'Could not parse usage data from any available workspace'
  ),
  exactError(
    'auto.lib.rateLimits.errors.minimaxCookieNotConfigured',
    'MiniMax session cookie not configured'
  ),
  exactError(
    'auto.lib.rateLimits.errors.minimaxSessionExpired',
    'MiniMax session expired. Replace the MiniMax cookie in Settings.'
  ),
  exactError(
    'auto.lib.rateLimits.errors.minimaxAuthCookieMissing',
    'MiniMax auth cookie not found — paste a Cookie header with _token'
  ),
  exactError(
    'auto.lib.rateLimits.errors.minimaxModelUsageMissing',
    'MiniMax usage data for the configured model was not found'
  ),
  exactError(
    'auto.lib.rateLimits.errors.minimaxCookieDecryptFailed',
    'MiniMax session cookie could not be decrypted'
  ),
  exactError('auto.lib.rateLimits.errors.kimiNotSignedIn', 'Not signed in to Kimi Code'),
  exactError(
    'auto.lib.rateLimits.errors.kimiCredentialsInvalid',
    'Kimi credentials file is invalid'
  ),
  exactError(
    'auto.lib.rateLimits.errors.kimiCredentialsMissingToken',
    'Kimi credentials file is missing an access token'
  ),
  exactError(
    'auto.lib.rateLimits.errors.kimiQuotaWindowsMissing',
    'Kimi usage response did not include quota windows'
  ),
  {
    test: /^WSL Kimi home unavailable for (.+)$/i,
    key: 'auto.lib.rateLimits.errors.wslKimiHomeUnavailable',
    fallback: 'WSL Kimi home unavailable for {{distro}}',
    vars: (m) => ({ distro: m[1] ?? '' })
  },
  {
    test: /^Kimi session expired — run kimi (.+), then retry usage\.$/i,
    key: 'auto.lib.rateLimits.errors.kimiSessionExpired',
    fallback: 'Kimi session expired — run kimi {{where}}, then retry usage.',
    vars: (m) => ({ where: m[1] ?? '' })
  },
  {
    test: /^Kimi usage request unauthorized \(HTTP (\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.kimiUsageUnauthorizedHttp',
    fallback: 'Kimi usage request unauthorized (HTTP {{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  {
    test: /^Kimi usage request failed \(HTTP (\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.kimiUsageFailedHttp',
    fallback: 'Kimi usage request failed (HTTP {{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  exactError(
    'auto.lib.rateLimits.errors.grokNotSignedIn',
    'Not signed in to Grok — run grok login'
  ),
  exactError('auto.lib.rateLimits.errors.grokAuthInvalid', 'Grok auth file is invalid'),
  exactError('auto.lib.rateLimits.errors.grokAuthUnreadable', 'Unable to read Grok auth file'),
  exactError(
    'auto.lib.rateLimits.errors.grokSignInExpired',
    'Grok sign-in expired — run grok on the computer running Mio; sign in if prompted. No chat message is needed.'
  ),
  exactError(
    'auto.lib.rateLimits.errors.grokBillingConfigMissing',
    'Grok billing response did not include config'
  ),
  exactError(
    'auto.lib.rateLimits.errors.grokBillingUsageMissing',
    'Grok billing response did not include credit usage'
  ),
  {
    test: /^Grok usage request unauthorized \(HTTP (\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.grokUsageUnauthorizedHttp',
    fallback: 'Grok usage request unauthorized (HTTP {{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  {
    test: /^Grok usage request failed \(HTTP (\d+)\)$/i,
    key: 'auto.lib.rateLimits.errors.grokUsageFailedHttp',
    fallback: 'Grok usage request failed (HTTP {{status}})',
    vars: (m) => ({ status: m[1] ?? '' })
  },
  exactError(
    'auto.lib.rateLimits.errors.grokBuild2UsageUnsupported',
    'Grok usage is not available yet for Grok Build 2.0 sign-ins'
  ),
  exactError('auto.lib.rateLimits.errors.codexNotSignedIn', 'Codex not signed in'),
  exactError('auto.lib.rateLimits.errors.codexHomeUnavailable', 'Codex home unavailable'),
  {
    test: /^WSL Codex home unavailable for (.+)$/i,
    key: 'auto.lib.rateLimits.errors.wslCodexHomeUnavailable',
    fallback: 'WSL Codex home unavailable for {{distro}}',
    vars: (m) => ({ distro: m[1] ?? '' })
  },
  exactError(
    'auto.lib.rateLimits.errors.codexRebuildingIndex',
    'Codex is rebuilding its session index; usage will refresh when recovery finishes'
  ),
  {
    test: /\bchatgpt authentication required to read rate limits\b/i,
    key: 'auto.lib.rateLimits.errors.chatgptAuthRequired',
    fallback: 'ChatGPT authentication required to read rate limits'
  }
]
