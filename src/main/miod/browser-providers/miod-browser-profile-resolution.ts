import { BrowserError } from '../../browser/browser-error'
import type {
  BrowserWorkspaceProfiles,
  RuntimeBrowserCommandHost
} from '../../runtime/browser/commands/browser-command-contracts'
import { DEFAULT_BROWSER_PROFILE_ID } from '../../runtime/browser/client-pages/browser-client-page-opening'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

export type BrowserProfileResolvers = {
  engineDefault?: () => Promise<string | null>
  desktopProfile?: (profileId?: string, preferences?: BrowserWorkspaceProfiles) => Promise<string>
}

export function miodBrowserProfileId(profileId: string | undefined): string {
  if (profileId !== undefined && profileId !== DEFAULT_BROWSER_PROFILE_ID) {
    throw new BrowserError('invalid_argument', `Browser profile ${profileId} was not found`)
  }
  return DEFAULT_BROWSER_PROFILE_ID
}

export function resolveDesktopBrowserProfile(
  host: RuntimeBrowserCommandHost,
  resolvers: BrowserProfileResolvers,
  profileId: string | undefined,
  workspace: { id: string; repoId?: string; hostId?: ExecutionHostId } | undefined
): Promise<string> {
  return resolvers.desktopProfile
    ? resolvers.desktopProfile(
        profileId,
        workspace && host.getBrowserWorkspaceProfiles?.(workspace)
      )
    : Promise.resolve(miodBrowserProfileId(profileId))
}
