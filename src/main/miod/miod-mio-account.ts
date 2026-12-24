import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { botAccountSwitchBlocker } from '../bots/bot-account-switch-blocker'
import { MioAccountService } from '../mio-profiles/mio-account-service'
import { flushUnsavedCloudSessions } from '../mio-profiles/cloud-session/profile-cloud-session-owner'
import { installMioServerSignIn, MioServerSignIn } from '../mio-profiles/mio-server-sign-in'
import { GoogleConnect, installGoogleConnect } from '../google/google-connect'
import type { BotController } from '../bots/bot-controller'
import type { ConnectorCloud } from '../connector-cloud/connector-cloud'
import type { MiodRelay } from './miod-relay'
import type { BackendServiceCleanup } from '../backend/service-composition'
import { miodServedProfileId } from './miod-served-profile'
import type * as MiodConnector from './miod-connector'
import { scheduleTeamPolicyRefresh } from '../mio-profiles/cloud-auth/team-policy-refresh'
import { getMioCloudSignInProgress } from '../mio-profiles/cloud-auth/profile-cloud-sign-in-progress'
import { desktopLauncherChannel } from './host-lifecycle/miod-lifecycle'

/** The daemon's relay host and its Mio account, which signs the relay in and out. */
export async function installMiodRelayAndAccount(
  runtime: Parameters<typeof installMiodMioAccount>[0],
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): Promise<{ relay: MiodRelay; account: MioAccountService }> {
  const { createMiodRelay } = await import('./miod-relay')
  const relay = createMiodRelay(registerCleanup)
  const account = installMiodMioAccount(runtime, relay, registerCleanup)
  return { relay, account }
}

/** The daemon's connector host, loaded on first use like its relay. */
export async function installMiodConnectorHost(
  ...args: Parameters<typeof MiodConnector.installMiodConnector>
): Promise<ReturnType<typeof MiodConnector.installMiodConnector>> {
  const { installMiodConnector } = await import('./miod-connector')
  return installMiodConnector(...args)
}

/** The desktop shell opens the PKCE link from sign-in progress. Headless clients relay a code. */
export function installMiodMioAccount(
  runtime: {
    bots: Pick<BotController, 'list'>
    serveMioProfile: (profileId: string) => void
    getConnectorCloud: () => Pick<
      ConnectorCloud,
      'accountChanged' | 'signOutStarted' | 'signOutFinished' | 'signedIn'
    > | null
  },
  relay: Pick<MiodRelay, 'accountChanged' | 'signOutStarted'>,
  registerCleanup: (cleanup: BackendServiceCleanup) => void,
  /** The profile miod serves, chosen at startup. */
  profileId = miodServedProfileId()
): MioAccountService {
  if (profileId) {
    runtime.serveMioProfile(profileId)
  }
  const account = new MioAccountService({
    openBrowser: async (url) => {
      if (!desktopLauncherChannel || getMioCloudSignInProgress()?.link !== url) {
        throw new Error('Sign in from the desktop app or a paired client.')
      }
    },
    accountBoundLinks: botAccountSwitchBlocker({
      bots: () => runtime.bots,
      profileId: () => profileId
    }),
    // A sign-out or switch on this server stops its relay and connector at once, as on the desktop.
    hooks: {
      onAuthMutation: () => {
        relay.accountChanged()
        runtime.getConnectorCloud()?.accountChanged()
      },
      onSignedIn: () => runtime.getConnectorCloud()?.signedIn(),
      onBeforeSignOut: () => {
        relay.signOutStarted()
        runtime.getConnectorCloud()?.signOutStarted()
      },
      onAfterSignOut: () => runtime.getConnectorCloud()?.signOutFinished()
    }
  })
  const server = new MioServerSignIn({ account })
  installMioServerSignIn(server)
  server.startDailyRefresh()
  registerCleanup(scheduleTeamPolicyRefresh(account))
  // A rotation saved only in memory would be replayed after restart and end the session family.
  getAppEnvironment().onWillQuit(flushUnsavedCloudSessions)
  registerCleanup(() => installMioServerSignIn(null))
  // No browser here: Google sign-in prints its link and takes the pasted address, or a paired desktop's.
  installGoogleConnect(new GoogleConnect())
  registerCleanup(() => installGoogleConnect(null))
  return account
}
