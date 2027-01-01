import type { CommandHandler } from '../dispatch/dispatch'
import { getRequiredStringFlag, getRequiredStringFlagAllowingEmpty } from '../arguments/flags'
import { pageAction, pageRequest, stringAction } from './browser-page-action'

function storageHandlers(area: 'local' | 'session'): Record<string, CommandHandler> {
  return {
    [`storage ${area} get`]: stringAction(`browser.storage.${area}.get`, 'key', (value) =>
      JSON.stringify(value, null, 2)
    ),
    [`storage ${area} set`]: pageRequest(`browser.storage.${area}.set`, ({ flags }) => {
      const key = getRequiredStringFlag(flags, 'key')
      // An empty value differs from an absent key.
      const value = getRequiredStringFlagAllowingEmpty(flags, 'value')
      return {
        params: { key, value },
        format: () => `${area}Storage["${key}"] set`
      }
    }),
    [`storage ${area} clear`]: pageAction(
      `browser.storage.${area}.clear`,
      () => `${area}Storage cleared`
    )
  }
}

export const BROWSER_STORAGE_HANDLERS: Record<string, CommandHandler> = {
  ...storageHandlers('local'),
  ...storageHandlers('session')
}
