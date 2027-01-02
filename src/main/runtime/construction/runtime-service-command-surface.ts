import { lazyCommandSurface } from './lazy-command'
import type { RuntimeAccountController } from '../agent-session/environment/runtime-account-controller'
import type { RuntimeAiVaultCommands } from '../integrations/ai-vault/runtime-ai-vault-commands'
import type { RuntimeBrowserDriverController } from '../browser/driver/runtime-browser-driver-controller'
import type { RuntimeClientEventBus } from '../client/events/runtime-client-event-bus'
import type { RuntimeMessageWaiters } from '../orchestration/mailbox/runtime-message-waiters'
import type { RuntimeMobileDictationController } from '../speech/runtime-mobile-dictation-controller'
import type { RuntimeMobileNotificationController } from '../push/notifications/runtime-mobile-notification-controller'
import type { RuntimeMobileSpeechCatalog } from '../speech/runtime-mobile-speech-catalog'
import type { LazyMobileSpeechOwners } from '../speech/lazy-mobile-speech-owners'
import type { RuntimeNativeChatDraftResolutions } from '../agent-session/launch/runtime-native-chat-draft-resolutions'
import type { RuntimeSessionSearchSettingsController } from '../integrations/ai-vault/runtime-session-search-settings'
import type { RuntimeSubscriptionRegistry } from '../client/runtime-subscription-registry'
import type { NotificationAttentionAcknowledgement } from '../../../shared/notifications/notification-settings-types'

type MobileSpeechCommands = {
  listMobileSpeechModels: RuntimeMobileSpeechCatalog['list']
  downloadMobileSpeechModel: RuntimeMobileSpeechCatalog['download']
  deleteMobileSpeechModel: RuntimeMobileSpeechCatalog['delete']
  configureMobileDictation: RuntimeMobileSpeechCatalog['configure']
  getOpenAiSpeechKeyStatus: RuntimeMobileSpeechCatalog['openAiKeyStatus']
  setOpenAiSpeechKey: RuntimeMobileSpeechCatalog['setOpenAiKey']
  clearOpenAiSpeechKey: RuntimeMobileSpeechCatalog['clearOpenAiKey']
  startMobileDictation: RuntimeMobileDictationController['start']
  feedMobileDictation: RuntimeMobileDictationController['feed']
  finishMobileDictation: RuntimeMobileDictationController['finish']
  cancelMobileDictation: RuntimeMobileDictationController['cancel']
}

export type RuntimeServiceCommandSurface = ReturnType<typeof bindServiceCommands> & {
  notifyMessageArrived(handle: string, messageType?: string): void
}

type RuntimeServiceCommandOwners = {
  aiVault: RuntimeAiVaultCommands
  sessionSearchSettings: RuntimeSessionSearchSettingsController
  clientEvents: RuntimeClientEventBus
  nativeChatDraftResolutions: RuntimeNativeChatDraftResolutions
  subscriptions: RuntimeSubscriptionRegistry
  mobileNotifications: RuntimeMobileNotificationController
  accounts: RuntimeAccountController
  mobileSpeechOwners: LazyMobileSpeechOwners
  browserDrivers: RuntimeBrowserDriverController
  messageWaiters: RuntimeMessageWaiters
}

export function installRuntimeServiceCommandSurface(
  target: RuntimeServiceCommandSurface,
  owners: RuntimeServiceCommandOwners
): void {
  Object.assign(target, bindServiceCommands(owners))
}

function bindServiceCommands(owners: RuntimeServiceCommandOwners) {
  const vault = owners.aiVault
  const sessionSearchSettings = owners.sessionSearchSettings
  const events = owners.clientEvents
  const drafts = owners.nativeChatDraftResolutions
  const subscriptions = owners.subscriptions
  const notifications = owners.mobileNotifications
  const accounts = owners.accounts
  const speechOwners = owners.mobileSpeechOwners
  const browsers = owners.browserDrivers
  const waiters = owners.messageWaiters
  return {
    listAiVaultSessions: vault.list.bind(vault),
    resolveAiVaultSessionTitles: vault.resolveTitles.bind(vault),
    prepareAiVaultSessionResume: vault.prepare.bind(vault),
    deleteAiVaultSession: vault.delete.bind(vault),
    setSessionSearchEnabled: sessionSearchSettings.setEnabled.bind(sessionSearchSettings),
    onClientEvent: events.on.bind(events),
    notifyNativeChatLaunchDraftResolved: drafts.notify.bind(drafts),
    registerSubscriptionCleanup: subscriptions.register.bind(subscriptions),
    registerOwnedSubscriptionCleanup: subscriptions.registerOwned.bind(subscriptions),
    cleanupSubscription: subscriptions.cleanup.bind(subscriptions),
    retrySubscriptionCleanupAfter: subscriptions.retryAfter.bind(subscriptions),
    cleanupSubscriptionAndWait: subscriptions.cleanupAndWait.bind(subscriptions),
    cleanupSubscriptionsByPrefix: subscriptions.cleanupByPrefix.bind(subscriptions),
    cleanupSubscriptionsForConnection: subscriptions.cleanupForConnection.bind(subscriptions),
    cleanupSubscriptionIfOwnedByConnection:
      subscriptions.cleanupIfOwnedByConnection.bind(subscriptions),
    getSubscriptionRegistrationVersion: subscriptions.getRegistrationVersion.bind(subscriptions),
    releaseSubscriptionByRequest: subscriptions.releaseByRequest.bind(subscriptions),
    onNotificationDispatched: notifications.onDispatched.bind(notifications),
    getMobileNotificationListenerCount: notifications.getListenerCount.bind(notifications),
    dispatchMobileNotification: notifications.dispatch.bind(notifications),
    reportDesktopClientPresence: notifications.reportDesktopClientPresence.bind(notifications),
    getMissedNotificationsSince: notifications.getMissedSince.bind(notifications),
    configureNotificationDismissalStore: notifications.configureDismissalStore.bind(notifications),
    closeNotificationDismissals: notifications.closeDismissals.bind(notifications),
    reconcileDismissedPushes: notifications.reconcileDismissedPushes.bind(notifications),
    getMobileNotificationEpoch: notifications.getEpoch.bind(notifications),
    dismissMobileNotification: notifications.dismiss.bind(notifications),
    retireNotificationAttention: notifications.acknowledgeAttention.bind(notifications),
    acknowledgeNotificationAttention(acknowledgement: NotificationAttentionAcknowledgement): void {
      notifications.acknowledgeAttention(acknowledgement)
      events.emit({ type: 'notificationAttentionAcknowledged', acknowledgement })
    },
    reconcileStructuredPromptAttention:
      notifications.reconcileStructuredPromptAttention.bind(notifications),
    dispatchPluginNotification: notifications.dispatchPlugin.bind(notifications),
    dispatchOwnerNotice: notifications.dispatchOwnerNotice.bind(notifications),
    setMobilePushRegistrar: notifications.setPushRegistrar.bind(notifications),
    hasActiveMobilePushRegistration: notifications.hasActivePushRegistration.bind(notifications),
    testMobilePushDevice: notifications.testPushDevice.bind(notifications),
    registerMobilePushDevice: notifications.registerPushDevice.bind(notifications),
    unregisterMobilePushDevice: notifications.unregisterPushDevice.bind(notifications),
    coveredMobilePushTokenDigests: notifications.coveredPushTokenDigests.bind(notifications),
    setAccountServices: accounts.setServices.bind(accounts),
    getDataAccountsSnapshot: accounts.dataAccountsSnapshot.bind(accounts),
    getApiProvider: accounts.getApiProvider.bind(accounts),
    saveApiProvider: accounts.saveApiProvider.bind(accounts),
    manageApiServices: accounts.manageApiServices.bind(accounts),
    importMagpieApiProviders: accounts.importMagpieApiProviders.bind(accounts),
    importMagpieCodexAccounts: accounts.importMagpieCodexAccounts.bind(accounts),
    importMagpieAccounts: accounts.importMagpieAccounts.bind(accounts),
    setCommitMessageAgentEnvironmentResolvers:
      accounts.setCommitMessageAgentEnvironment.bind(accounts),
    getCommitMessageAgentEnvironmentResolvers:
      accounts.getCommitMessageAgentEnvironment.bind(accounts),
    getAccountsSnapshot: accounts.getSnapshot.bind(accounts),
    getAccountsStreamSnapshot: accounts.getStreamSnapshot.bind(accounts),
    getUsageRateLimits: accounts.usageRateLimits.bind(accounts),
    requireUsageRateLimits: accounts.requireUsageRateLimits.bind(accounts),
    refreshAccountsForMobile: accounts.refreshForMobile.bind(accounts),
    refreshAccountsForMobileSubscriber: accounts.refreshForMobileSubscriber.bind(accounts),
    selectClaudeAccount: accounts.selectClaude.bind(accounts),
    selectCodexAccount: accounts.selectCodex.bind(accounts),
    selectCodexAccountForTarget: accounts.selectCodexForTarget.bind(accounts),
    consumeCodexRateLimitResetCredit: accounts.consumeCodexResetCredit.bind(accounts),
    removeClaudeAccount: accounts.removeClaude.bind(accounts),
    addClaudeAccount: accounts.addClaude.bind(accounts),
    reauthenticateClaudeAccount: accounts.reauthenticateClaude.bind(accounts),
    cancelClaudePendingLogin: accounts.cancelClaudePendingLogin.bind(accounts),
    waitForClaudeSignInLink: accounts.waitForClaudeSignInLink.bind(accounts),
    beginClaudeSignIn: accounts.beginClaudeSignIn.bind(accounts),
    finishClaudeSignIn: accounts.finishClaudeSignIn.bind(accounts),
    cancelClaudeSignIn: accounts.cancelClaudeSignIn.bind(accounts),
    runHostAccountSignIn: accounts.runHostSignIn.bind(accounts),
    removeCodexAccount: accounts.removeCodex.bind(accounts),
    addCodexAccount: accounts.addCodex.bind(accounts),
    reauthenticateCodexAccount: accounts.reauthenticateCodex.bind(accounts),
    cancelCodexPendingLogin: accounts.cancelCodexPendingLogin.bind(accounts),
    getCodexPendingLoginUrl: accounts.getCodexPendingLoginUrl.bind(accounts),
    renameManagedAccount: accounts.renameAccount.bind(accounts),
    addCodexAccountFromHome: accounts.addCodexFromHome.bind(accounts),
    addDataAccountFromHome: accounts.addDataFromHome.bind(accounts),
    selectDataAccount: accounts.selectData.bind(accounts),
    removeDataAccount: accounts.removeData.bind(accounts),
    onAccountsChanged: accounts.onChanged.bind(accounts),
    setHostAccountLaunchEnv: accounts.setHostLaunchEnv.bind(accounts),
    restoreHostAccountLaunchEnv: accounts.restoreHostLaunchEnv.bind(accounts),
    ...mobileSpeechCommands(speechOwners, accounts),
    getAllBrowserDrivers: browsers.getAll.bind(browsers),
    reclaimBrowserForDesktop: browsers.reclaimForDesktop.bind(browsers),
    waitForMessage: waiters.wait.bind(waiters),
    notifyMessageWaiters: waiters.notify.bind(waiters),
    cancelMessageWaiters: waiters.cancel.bind(waiters)
  }
}

function mobileSpeechCommands(
  speechOwners: LazyMobileSpeechOwners,
  accounts: RuntimeAccountController
): MobileSpeechCommands {
  const speech = lazyCommandSurface(speechOwners.loadMobileSpeech, [
    'list',
    'download',
    'delete',
    'configure',
    'openAiKeyStatus',
    'setOpenAiKey',
    'clearOpenAiKey'
  ])
  const dictation = lazyCommandSurface(speechOwners.loadMobileDictation, ['start', 'cancel'])
  return {
    listMobileSpeechModels: speech.list,
    downloadMobileSpeechModel: speech.download,
    deleteMobileSpeechModel: speech.delete,
    configureMobileDictation: speech.configure,
    getOpenAiSpeechKeyStatus: speech.openAiKeyStatus,
    setOpenAiSpeechKey: speech.setOpenAiKey,
    clearOpenAiSpeechKey: speech.clearOpenAiKey,
    startMobileDictation: dictation.start,
    feedMobileDictation: (params) => {
      const loaded = speechOwners.getLoadedMobileDictation()
      if (!loaded) {
        throw new Error('dictation_stream_not_started')
      }
      return loaded.feed(params)
    },
    finishMobileDictation: (params) =>
      speechOwners
        .loadMobileDictation()
        .then((loaded) => loaded.finish(params, accounts.getCommitMessageAgentEnvironment())),
    cancelMobileDictation: dictation.cancel
  }
}
