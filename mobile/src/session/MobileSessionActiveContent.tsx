import { MobileSessionBotIdentity } from './native-chat/MobileSessionBotIdentity'
import { MobileBotCardHostProvider } from './native-chat/transcript/bot-cards/MobileBotCardHostProvider'
import { nativeChatTerminalRunner } from './native-chat/native-chat-terminal-runner'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { CircleAlert } from 'lucide-react-native'
import { MobileBrowserTabBody } from '../browser/MobileBrowserTabBody'
import { MobileNativeChatOverlay } from './native-chat/MobileNativeChatOverlay'
import { useMobileSessionNativeChatHostOutage } from './native-chat/status/mobile-native-chat-host-outage'
import { MobileAgentMessageProvider } from './native-chat/transcript/agent-messages/MobileAgentMessageProvider'
import { hostBotsKey } from '../bots/host-bots-read'
import { MobileNativeChatForkProvider } from './MobileNativeChatForkProvider'
import { useMobileAgentMessageNavigation } from './use-mobile-agent-message-navigation'
import { MobileNativeChatDictationPreviewContext } from './native-chat/composer/dictation/mobile-native-chat-dictation-preview-context'
import { resolveMobileNativeChatSessionId } from './native-chat/conversation/mobile-native-chat-eligibility'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { stylesSheet } from './mobile-session-styles'
import { renderAnimatedToast } from '../components/feedback/TransientToast'
import type { MobileSessionController } from './use-mobile-session-controller'
import { useMobileSessionContentKeyboardLift } from '../terminal/session/input-controls/use-mobile-session-keyboard-lift'
import { useOpenUrlInMio } from '../browser/tab-navigation/use-open-url-in-mio'
import { useMobileTerminalLinkOpen } from '../terminal/session/links/use-mobile-terminal-link-open'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { useOpenHostAccounts } from '../accounts/use-open-mobile-accounts'
import { useChatAccountSignIn } from '../accounts/sign-in/use-chat-account-sign-in'
import { useHostProfile } from '../host-catalog/use-host-profile'
import { useHostDisplay } from '../host-descriptors/use-host-display'
import { FileReader } from '../files/session-documents/MobileSessionFileReader'
import { MobileSessionContentState } from './MobileSessionContentState'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { MarkdownReader } from '../files/session-documents/MobileSessionMarkdownReader'
import { markdownTabDraftKey } from '../drafts/document-edit-draft-rows'
import { workspaceDraftRowKey } from '../drafts/durable-draft-rows'
import { loadMarkdownPreviewImage } from '../files/markdown/mobile-markdown-image-source'
import { MobileSessionTerminalPanes } from './MobileSessionTerminalPanes'

export function MobileSessionActiveContent(props: {
  controller: MobileSessionController
  onTerminalHeightChange: (height: number) => void
}) {
  const { controller, onTerminalHeightChange } = props
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const executionHost = useWorkspaceExecutionHost()
  const [paneFrame, setPaneFrame] = useState({ width: 0, height: 0 })
  const {
    hostId,
    worktreeId,
    client,
    diffComments,
    diffCommentBusy,
    createError,
    dictationMode,
    dictationEnabled,
    toastMessage,
    browserScreencastSupported,
    showToast,
    nativeChatSendError,
    dictation,
    chatDictationPreview,
    handleDictationToggle,
    handleDictationPressIn,
    handleDictationPressOut,
    readMarkdownTab,
    addDiffCommentForFile,
    deleteDiffCommentForFile,
    copyDiffCommentsToClipboard,
    sendDiffCommentsToAgent,
    sendingDiffCommentIds,
    updateMarkdownLocalContent,
    copyMarkdownText,
    discardMarkdownLocalContent,
    saveMarkdownTab,
    notifyTerminalFrame,
    handleNativeChatFileTap,
    activeMarkdownTab,
    activeFileTab,
    activeBrowserTab,
    activePendingTerminalTab,
    isPendingTerminalRecoveryParked,
    retryPendingTerminalRecovery,
    showLoadingState,
    showEmptyState
  } = controller
  const { keyboardLift, activeTerminalKeyboardLift, toastAnimatedStyle } =
    useMobileSessionContentKeyboardLift(controller)
  const openUrlInMio = useOpenUrlInMio(controller)
  const terminalLinks = useMobileTerminalLinkOpen(controller, openUrlInMio)
  const hostProfile = useHostProfile(hostId)
  const hostTitle = useHostDisplay(hostProfile).title
  const nativeChatHostOutage = useMobileSessionNativeChatHostOutage(controller, hostTitle, t)
  const nativeChatImageSource = useMemo(
    () => (client ? { client, worktreeId } : undefined),
    [client, worktreeId]
  )
  const openNativeChatAccounts = useOpenHostAccounts(controller.router, hostId)
  // Accounts open on the paired host, so a chat another server runs offers none.
  const chatAccounts = useChatAccountSignIn({
    client,
    onPairedHost: executionHost === undefined,
    hostName: hostTitle,
    onSignedIn: showToast,
    openAccounts: openNativeChatAccounts
  })
  const openSender = useMobileAgentMessageNavigation(controller, executionHost)
  const { presentedConnState, showOfflineState, forceReconnectHost } = controller
  // Review notes are for working-tree diffs only.
  const fileTabTakesNotes =
    activeFileTab?.diffSource === 'staged' || activeFileTab?.diffSource === 'unstaged'
  const toast = renderAnimatedToast(toastMessage, toastAnimatedStyle)
  const content =
    showLoadingState || showEmptyState || showOfflineState ? (
      <MobileSessionContentState
        connState={presentedConnState}
        hostName={hostTitle}
        lastTabs={controller.visibleTabs.length > 0 ? { hostId, worktreeId } : null}
        loading={showLoadingState}
        creating={controller.createTabBusy}
        createError={createError}
        onReconnect={forceReconnectHost ? () => void forceReconnectHost(hostId) : null}
        onRetryTabs={() => void retryPendingTerminalRecovery()}
        onNewTab={controller.handleOpenNewTab}
      />
    ) : activeMarkdownTab ? (
      <View style={styles.markdownFrame}>
        <MarkdownReader
          documentId={activeMarkdownTab.id}
          draftKey={markdownTabDraftKey(
            { hostId, executionHost, worktreeId },
            activeMarkdownTab.id
          )}
          doc={controller.markdownDocs.get(activeMarkdownTab.id)}
          onRefresh={() => void readMarkdownTab(activeMarkdownTab)}
          onChange={(content) => updateMarkdownLocalContent(activeMarkdownTab.id, content)}
          onSave={() => void saveMarkdownTab(activeMarkdownTab)}
          onCopy={(text) => void copyMarkdownText(text)}
          onDiscard={() => discardMarkdownLocalContent(activeMarkdownTab)}
          loadImageSource={(path) =>
            loadMarkdownPreviewImage(client, worktreeId, activeMarkdownTab.relativePath, path)
          }
          keyboardLift={keyboardLift}
        />
        {toast}
      </View>
    ) : activeFileTab ? (
      <View style={styles.markdownFrame}>
        <FileReader
          documentId={JSON.stringify([hostId, executionHost, worktreeId, activeFileTab.id])}
          client={client}
          doc={controller.fileDocs.get(activeFileTab.id)}
          title={activeFileTab.title || t('session.activeContent.fileTitle', 'File')}
          relativePath={activeFileTab.relativePath}
          language={activeFileTab.language}
          noteDraftKey={
            fileTabTakesNotes
              ? workspaceDraftRowKey(
                  'fileNote',
                  { hostId, executionHost, worktreeId },
                  activeFileTab.relativePath
                )
              : undefined
          }
          diffCommentActions={
            fileTabTakesNotes
              ? {
                  comments: diffComments,
                  sendingCommentIds: sendingDiffCommentIds,
                  busy: diffCommentBusy,
                  onAdd: addDiffCommentForFile,
                  onDelete: deleteDiffCommentForFile,
                  onCopyAll: copyDiffCommentsToClipboard,
                  onSendAll: sendDiffCommentsToAgent
                }
              : undefined
          }
        />
        {toast}
      </View>
    ) : activeBrowserTab ? (
      <View style={styles.browserFrame}>
        {/* Why: pane owns imperative frame refs; don't render a stale frame while the old stream effect cleans up. */}
        <MobileBrowserTabBody
          key={activeBrowserTab.browserPageId ?? activeBrowserTab.id}
          client={client}
          worktreeId={worktreeId}
          tab={activeBrowserTab}
          screencastSupported={browserScreencastSupported}
          hostSupport={controller.browserHostSupport}
          keyboardLift={keyboardLift}
          bottomInset={controller.insets.bottom}
          onToast={showToast}
        />
        {toast}
      </View>
    ) : activePendingTerminalTab ? (
      isPendingTerminalRecoveryParked ? (
        <MobileStateView
          icon={CircleAlert}
          title={t(
            'session.activeContent.terminalTakingLonger',
            'Terminal is taking longer than expected'
          )}
          action={{
            label: t('common.retry', 'Retry'),
            onPress: () => void retryPendingTerminalRecovery()
          }}
        />
      ) : (
        <MobileStateView
          loading
          title={
            activePendingTerminalTab.title ||
            t('session.activeContent.loadingTerminal', 'Loading terminal')
          }
        />
      )
    ) : (
      <View style={styles.terminalFrame}>
        <MobileSessionTerminalPanes
          controller={controller}
          paneFrame={paneFrame}
          keyboardLift={keyboardLift}
          activeTerminalKeyboardLift={activeTerminalKeyboardLift}
          onOpenUrl={terminalLinks.handleTerminalOpenUrl}
        />
        <MobileNativeChatDictationPreviewContext.Provider value={chatDictationPreview}>
          <MobileAgentMessageProvider
            key={JSON.stringify([hostId, executionHost, worktreeId])}
            tabs={controller.sessionTabs}
            terminals={controller.terminals}
            scopeKey={nativeChatImageSource}
            hostKey={hostBotsKey(hostId, executionHost)}
            worktreeId={worktreeId}
            open={openSender}
          >
            <MobileNativeChatForkProvider controller={controller}>
              <MobileBotCardHostProvider {...{ client, hostId, executionHost, hostTitle }}>
                <MobileSessionBotIdentity controller={controller}>
                  <MobileNativeChatOverlay
                    controller={controller.nativeChatController}
                    imageSource={nativeChatImageSource}
                    worktreePath={controller.worktreePath}
                    connState={controller.connState}
                    activeSessionTabId={controller.activeSessionTab?.id}
                    onOpenFile={handleNativeChatFileTap}
                    images={controller.nativeChatImages}
                    structuredComposer={controller.nativeChatStructuredComposer}
                    onMicPress={dictationEnabled ? handleDictationToggle : undefined}
                    micActive={dictation.isStarting || dictation.isRecording}
                    micStarting={dictation.isStarting}
                    micProcessing={dictation.isProcessing}
                    dictationMode={dictationMode}
                    onMicPressIn={handleDictationPressIn}
                    onMicPressOut={handleDictationPressOut}
                    inputLockReason={controller.nativeChatOverlayInputLockReason}
                    sendErrorMessage={nativeChatSendError.message}
                    onClearSendError={nativeChatSendError.clear}
                    sendSurfaceId={controller.nativeChatScopeKey ?? ''}
                    sessionId={resolveMobileNativeChatSessionId(controller.activeSessionTab)}
                    getSendCompletionGeneration={controller.getSendCompletionGeneration}
                    keyboardInset={keyboardLift}
                    // A workspace routed to another server stops with that server, whose name the phone lacks.
                    hostName={executionHost === undefined && hostProfile ? hostTitle : null}
                    onOpenUrlInMio={openUrlInMio}
                    linkOpenMode={controller.linkOpenMode}
                    hostOutage={nativeChatHostOutage}
                    onRunInTerminal={nativeChatTerminalRunner(controller)}
                    onOpenAccounts={chatAccounts.openAccounts}
                    accountSignIn={chatAccounts.accountSignIn}
                    onToast={controller.showToast}
                  />
                </MobileSessionBotIdentity>
              </MobileBotCardHostProvider>
            </MobileNativeChatForkProvider>
          </MobileAgentMessageProvider>
        </MobileNativeChatDictationPreviewContext.Provider>
        {terminalLinks.terminalLinkSheet}
        {chatAccounts.sheet}
        {toast}
      </View>
    )
  return (
    <View
      // Why: one frame under every branch; react-native-web observes onLayout only on a View that mounts with it.
      style={styles.contentFrame}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        notifyTerminalFrame({ width, height })
        onTerminalHeightChange(Math.floor(height))
        setPaneFrame((previous) =>
          previous.width === width && previous.height === height ? previous : { width, height }
        )
      }}
    >
      {content}
    </View>
  )
}
