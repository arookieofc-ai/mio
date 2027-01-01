import { workspaceCall, workspaceMethod } from '../method-by-permission'
import { ProfileCreate } from '../../../../../shared/rpc-contract/browser/browser-identity-params'
import {
  ProfileDelete,
  ProfileSetDefault,
  ProfileClearGoogleCookies,
  ProfileImportFromBrowser,
  TabProfileClone,
  TabSetProfile,
  TabShow
} from '../../../../../shared/rpc-contract/browser/browser-params'

export const BROWSER_PROFILE_METHODS = [
  workspaceCall('browser.tabSetProfile', TabSetProfile, 'browserTabSetProfile'),
  workspaceCall('browser.tabProfileShow', TabShow, 'browserTabProfileShow'),
  workspaceCall('browser.tabProfileClone', TabProfileClone, 'browserTabProfileClone'),
  workspaceMethod('browser.profileList', null, async (_params, { runtime }) =>
    runtime.browserProfileList()
  ),
  workspaceCall('browser.profileCreate', ProfileCreate, 'browserProfileCreate'),
  workspaceCall('browser.profileDelete', ProfileDelete, 'browserProfileDelete'),
  workspaceCall('browser.profileSetDefault', ProfileSetDefault, 'browserProfileSetDefault'),
  workspaceMethod('browser.profileDetectBrowsers', null, async (_params, { runtime }) =>
    runtime.browserProfileDetectBrowsers()
  ),
  workspaceCall(
    'browser.profileImportFromBrowser',
    ProfileImportFromBrowser,
    'browserProfileImportFromBrowser'
  ),
  workspaceCall(
    'browser.profileClearGoogleCookies',
    ProfileClearGoogleCookies,
    'browserProfileClearGoogleCookies'
  ),
  workspaceMethod('browser.profileClearDefaultCookies', null, async (_params, { runtime }) =>
    runtime.browserProfileClearDefaultCookies()
  )
]
