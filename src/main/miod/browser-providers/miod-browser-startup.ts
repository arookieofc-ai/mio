import { BrowserError } from '../../browser/browser-error'
import { BROWSER_UNAVAILABLE_ERROR_CODE } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeBrowserCommands } from '../../runtime/browser/commands/browser-commands'
import {
  browserUnavailableError,
  setRuntimeBrowserCommandsFactory
} from '../../runtime/browser/installation/runtime-browser-commands-factory'
import {
  resolveMiodBrowserProvider,
  type MiodBrowserProvider,
  type MiodBrowserProviderOptions
} from './miod-browser-provider'
import { miodClientPageCommand } from './miod-client-page-commands'
import { resolveTauriBrowserProfileId, tauriBrowserProfileCommand } from './tauri-browser-profiles'

/** Discover browsers asynchronously so authorization UI cannot block core RPC readiness. */
export function startMiodBrowserProvider(
  options: MiodBrowserProviderOptions,
  desktop = false
): {
  ready: Promise<void>
  stop(): Promise<void>
} {
  const controller = new AbortController()
  let provider: MiodBrowserProvider | null = null
  let startupError: unknown
  let stopping: Promise<void> | undefined
  const engineAvailable = (): boolean => !controller.signal.aborted && !!provider?.isAvailable()
  setRuntimeBrowserCommandsFactory(
    (host) => {
      let commands: RuntimeBrowserCommands | undefined
      const target: RuntimeBrowserCommands = Object.create(null)
      return new Proxy(target, {
        get: (_target, property) => {
          if (property === 'then' || typeof property !== 'string') {
            return undefined
          }
          const forward = (args: unknown[], name: string = property): unknown => {
            if (!engineAvailable() || !provider) {
              throw browserUnavailableError()
            }
            commands ??= provider.factory(host)
            return callBrowserCommand(commands, name, args)
          }
          if (desktop && property.startsWith('browserProfile')) {
            const command = tauriBrowserProfileCommand(property, host.getRuntimeId())
            if (command) {
              return command
            }
          }
          return (
            miodClientPageCommand(host, property, forward, engineAvailable, {
              engineDefault: () => provider?.getEngineDefaultProfileId?.() ?? Promise.resolve(null),
              desktopProfile: desktop ? resolveTauriBrowserProfileId : undefined
            }) ?? ((...args: unknown[]) => forward(args))
          )
        }
      })
    },
    {
      supportsGoogleCookieClear: () => provider?.supportsGoogleCookieClear?.() === true,
      listEngineSessionTabs: (worktreeId) => provider?.listEngineSessionTabs?.(worktreeId) ?? [],
      headless: true,
      clientHostingWithoutEngine: true,
      isAvailable: engineAvailable,
      extensionsUnsupportedReason: desktop
        ? 'Browser extensions are not supported in the Tauri desktop WebView.'
        : undefined
    }
  )
  const ready = Promise.resolve()
    .then(() => resolveMiodBrowserProvider({ ...options, signal: controller.signal }))
    .then(
      // The factory still serves desktop-hosted pages when no engine provider resolves.
      (resolved) => {
        provider = resolved
      },
      (error: unknown) => {
        startupError = error
        if (!controller.signal.aborted) {
          console.warn('[miod] Browser startup failed:', error)
        }
      }
    )
  return {
    ready,
    stop: () => {
      controller.abort()
      stopping ??= ready.then(async () => {
        await provider?.stop()
        // Resolver errors may include failed cleanup of partially started providers.
        if (startupError) {
          throw startupError
        }
      })
      return stopping
    }
  }
}

type BrowserCommandMember = (this: RuntimeBrowserCommands, ...args: unknown[]) => unknown

function isBrowserCommandMember(value: unknown): value is BrowserCommandMember {
  return typeof value === 'function'
}

function callBrowserCommand(
  commands: RuntimeBrowserCommands,
  name: string,
  args: unknown[]
): unknown {
  const member: unknown = name in commands ? commands[name] : undefined
  if (!isBrowserCommandMember(member)) {
    throw new BrowserError(BROWSER_UNAVAILABLE_ERROR_CODE, `Unknown browser command: ${name}`)
  }
  return member.call(commands, ...args)
}
