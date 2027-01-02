import type {
  BrowserCaptureStartResult,
  BrowserCaptureStopResult,
  BrowserConsoleResult,
  BrowserInterceptDisableResult,
  BrowserInterceptEnableResult,
  BrowserInterceptedRequest,
  BrowserNetworkLogResult
} from '../../shared/browser/runtime/runtime-browser-contracts'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { getOptionalPositiveIntegerFlag, getOptionalStringFlag } from '../arguments/flags'
import { pageAction } from './browser-page-action'

function captureLimit(flags: HandlerContext['flags']) {
  const limit = getOptionalPositiveIntegerFlag(flags, 'limit')
  return limit === undefined ? {} : { limit }
}

export const BROWSER_CAPTURE_HANDLERS: Record<string, CommandHandler> = {
  'intercept enable': pageAction<BrowserInterceptEnableResult>(
    'browser.intercept.enable',
    (v) => `Interception enabled for: ${(v.patterns ?? []).join(', ') || '*'}`,
    (flags) => {
      const patterns = getOptionalStringFlag(flags, 'patterns')
      return patterns ? { patterns: patterns.split(',').map((p) => p.trim()) } : {}
    }
  ),
  'intercept disable': pageAction<BrowserInterceptDisableResult>(
    'browser.intercept.disable',
    () => 'Interception disabled'
  ),
  'intercept list': pageAction<{ requests: BrowserInterceptedRequest[] }>(
    'browser.intercept.list',
    (v) => {
      if (v.requests.length === 0) {
        return 'No paused requests'
      }
      return v.requests.map((r) => `[${r.id}] ${r.method} ${r.url} (${r.resourceType})`).join('\n')
    }
  ),
  'capture start': pageAction<BrowserCaptureStartResult>(
    'browser.capture.start',
    () => 'Capture started (console + network)'
  ),
  'capture stop': pageAction<BrowserCaptureStopResult>(
    'browser.capture.stop',
    () => 'Capture stopped'
  ),
  console: pageAction<BrowserConsoleResult>(
    'browser.console',
    (v) => {
      if (v.entries.length === 0) {
        return 'No console entries'
      }
      return v.entries.map((e) => `[${e.level}] ${e.text}`).join('\n')
    },
    captureLimit
  ),
  network: pageAction<BrowserNetworkLogResult>(
    'browser.network',
    (v) => {
      if (v.entries.length === 0) {
        return 'No network entries'
      }
      return v.entries
        .map(
          (e) => `${e.status ?? '-'} ${e.method} ${e.url}${e.mimeType ? ` (${e.mimeType})` : ''}`
        )
        .join('\n')
    },
    captureLimit
  )
}
