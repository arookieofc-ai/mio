import type { ComponentProps, ContextType } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { MobileBotCardSendContext } from './bot-cards/mobile-bot-card-host'
import { MobileMarkdownBotCardContext } from '../../../components/markdown/blocks/mobile-markdown-bot-card-context'
import { MobileNativeChatChangedFilesCardContext } from './tool-results/mobile-native-chat-changed-files-card-context'
import {
  MobileNativeChatDisclosureContext,
  type MobileNativeChatDisclosureStore
} from './viewport/mobile-native-chat-disclosure-store'
import { MobileNativeChatScrollRootsBoundary } from './viewport/MobileNativeChatScrollRootsBoundary'
import { MobileNativeChatRowList } from './MobileNativeChatRowList'
import { MobileWorkerApprovalReceiptsContext } from './messages/MobileNativeChatWorkerApprovalReceipts'
import { useThemedStyles } from '../../../theme/themed-styles'
import { stylesSheet } from '../mobile-native-chat-view-styles'

type RowListProps = ComponentProps<typeof MobileNativeChatRowList>
type CardSend = ContextType<typeof MobileBotCardSendContext>
type MarkdownBotCard = ContextType<typeof MobileMarkdownBotCardContext>
type WorkerReceipts = ContextType<typeof MobileWorkerApprovalReceiptsContext>

export type MobileNativeChatTranscriptSurfaceProps = {
  rowList: RowListProps
  disclosures: MobileNativeChatDisclosureStore
  sendFromCard: CardSend
  drawReplyCard: MarkdownBotCard
  workerReceipts: WorkerReceipts
  drawsChangedFilesCard: boolean
  runPlacements: ReadonlyMap<string, string>
}

export function MobileNativeChatTranscriptSurface({
  rowList,
  disclosures,
  sendFromCard,
  drawReplyCard,
  workerReceipts,
  drawsChangedFilesCard,
  runPlacements
}: MobileNativeChatTranscriptSurfaceProps): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  return (
    <GestureHandlerRootView style={styles.listWrap}>
      <MobileNativeChatDisclosureContext.Provider value={disclosures}>
        <MobileBotCardSendContext.Provider value={sendFromCard}>
          <MobileMarkdownBotCardContext.Provider value={drawReplyCard}>
            <MobileNativeChatScrollRootsBoundary
              rowKeys={rowList.rowKeys}
              layoutKey={rowList.layoutKey}
              roots={disclosures.roots}
              runPlacements={runPlacements}
            >
              <MobileWorkerApprovalReceiptsContext value={workerReceipts}>
                <MobileNativeChatChangedFilesCardContext.Provider value={drawsChangedFilesCard}>
                  <MobileNativeChatRowList {...rowList} />
                </MobileNativeChatChangedFilesCardContext.Provider>
              </MobileWorkerApprovalReceiptsContext>
            </MobileNativeChatScrollRootsBoundary>
          </MobileMarkdownBotCardContext.Provider>
        </MobileBotCardSendContext.Provider>
      </MobileNativeChatDisclosureContext.Provider>
    </GestureHandlerRootView>
  )
}
