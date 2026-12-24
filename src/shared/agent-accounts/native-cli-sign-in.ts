import { isRecord } from '../validation/is-record'
import type { HostAccountSignInPhase } from './host-account-sign-in-types'
import type { NativeCliAccountProvider } from './managed-account-types'

export type NativeCliPrompt = { url: string; userCode: string | null }

export function nativeCliSignInErrorCode(message: unknown): string {
  return typeof message === 'string' &&
    ['unavailable', 'expired', 'storage', 'keychain', 'noPrompt', 'identity'].includes(message)
    ? message
    : 'login'
}

export type NativeCliSignInStatus = {
  provider: NativeCliAccountProvider
  flowId: string
  revision: number
  phase: HostAccountSignInPhase
  prompt?: NativeCliPrompt
  errorCode?: string
  label?: string
}

export function isNativeCliPrompt(
  provider: NativeCliAccountProvider,
  prompt: unknown
): prompt is NativeCliPrompt {
  if (
    !isRecord(prompt) ||
    typeof prompt.url !== 'string' ||
    !isNativeCliSignInPage(provider, prompt.url)
  ) {
    return false
  }
  return (
    (provider === 'grok' && prompt.userCode === null) ||
    (typeof prompt.userCode === 'string' && /^[A-Z0-9-]{6,16}$/.test(prompt.userCode))
  )
}

export function isNativeCliLabel(label: unknown): label is string {
  return (
    typeof label === 'string' &&
    label.trim().length > 0 &&
    label.length <= 120 &&
    !/\p{C}/u.test(label)
  )
}

const grokHosts = new Set([
  'auth.x.ai',
  'accounts.x.ai',
  'console.x.ai',
  'grok.com',
  'accounts.grok.com',
  'accounts.spacexsi.com',
  'auth.grok.com',
  'cursor.com',
  'www.cursor.com',
  'authenticator.cursor.sh'
])

export function isNativeCliSignInPage(provider: NativeCliAccountProvider, value: string): boolean {
  if (typeof value !== 'string' || /[\p{C}\s\\]/u.test(value) || !value.startsWith('https://')) {
    return false
  }
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      value.length > 4096
    ) {
      return false
    }
    if (provider === 'copilot') {
      return /^https:\/\/github\.com\/login\/device\/?$/.test(value)
    }
    return (
      grokHosts.has(url.hostname) && !/^\/oauth2\/(?:device\/code|token)\/?$/.test(url.pathname)
    )
  } catch {
    return false
  }
}
