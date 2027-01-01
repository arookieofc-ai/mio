// The pieces the phone's Composio setup cards share: what they act on, their heading and step, the
// host call with its busy state, and a line with its own leading mark.
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import type { ComposioSetupCardRef } from '../../../../../../src/shared/composio/composio-setup-card'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import { scaledType } from '../messages/mobile-native-chat-message-styles'
import type { MobileComposio } from './mobile-composio-store'
export { useBotCardAsyncAction as useComposioCall } from './MobileGoogleSetupCardParts'

/** What a Composio card acts on: the chat's host, the bot, and its Composio as last read. */
export type MobileComposioScope = {
  client: RpcClient
  hostKey: string
  card: ComposioSetupCardRef
  botName: string
  view: MobileComposio
  fontScale: number
}

export function composioHeading(t: Translate): string {
  return t('chat.botCards.composio.heading', 'Composio')
}

export function composioStep(t: Translate, card: ComposioSetupCardRef): string | null {
  return card.step
    ? t('chat.botCards.composio.step', 'Step {{index}} of {{total}}', {
        index: card.step.index,
        total: card.step.total
      })
    : null
}

/** A row of the card's body with its own leading mark, as the waiting line. */
export function MobileComposioLine({
  leading,
  text,
  fontScale
}: {
  leading: ReactNode
  text: string
  fontScale: number
}): React.JSX.Element {
  const lineStyles = useThemedStyles(lineStylesSheet)
  return (
    <View style={lineStyles.line}>
      {leading}
      <Text style={[lineStyles.text, scaledType(typography.metaSize, fontScale)]}>{text}</Text>
    </View>
  )
}

const lineStylesSheet = themedStyleSheet((colors) => ({
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, color: colors.textSecondary }
}))
