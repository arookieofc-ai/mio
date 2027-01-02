import { useState } from 'react'
import { Text, View } from 'react-native'
import { radii, spacing, type } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { MobileNativeChatDivider } from '../MobileNativeChatDivider'
import { MobileNativeChatEventSheet } from '../messages/MobileNativeChatEventSheet'
import { useMobileNativeChatMessageTimeLabel } from '../messages/MobileNativeChatMessageTime'

/** Where the chat carried on in a new agent session; the sheet says why and what came along. */
export function MobileNativeChatSessionDivider({
  agentName,
  sentence,
  timestamp,
  fontScale
}: {
  agentName: string | undefined
  /** The full reason, as the notice's own sentence words it. */
  sentence: string
  timestamp: number | null | undefined
  fontScale: number
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const [open, setOpen] = useState(false)
  const time = useMobileNativeChatMessageTimeLabel(timestamp)
  // The sign-in case is always Antigravity, as its sentence says.
  const label = agentName
    ? t('chat.sessionDivider.newAgentSession', 'New {{agent}} session', { agent: agentName })
    : t('chat.sessionDivider.newSession', 'New agent session')
  return (
    <>
      <MobileNativeChatDivider
        label={label}
        sub={t('chat.sessionDivider.historyNotCarried', 'Earlier messages weren’t carried over')}
        fontScale={fontScale}
        onPress={() => setOpen(true)}
      />
      <MobileNativeChatEventSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={label}
        subtitle={time?.short}
      >
        <Text style={styles.sentence}>{sentence}</Text>
        <View style={styles.fact}>
          <Text style={styles.key}>
            {t('chat.sessionDivider.earlierMessages', 'Earlier messages')}
          </Text>
          <Text style={styles.value}>
            {t('chat.sessionDivider.notCarriedOver', 'Not carried over')}
          </Text>
        </View>
      </MobileNativeChatEventSheet>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  // The drawer and the sheet's body each set 16: the group sits on the drawer's edge and the
  // sentence lines up with the group's words.
  sentence: {
    ...type.body,
    color: colors.chatForegroundStrong,
    paddingTop: spacing.sm
  },
  fact: {
    marginHorizontal: -spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.surface,
    backgroundColor: colors.sheetGroup
  },
  key: { ...type.rowTitle, flex: 1, color: colors.textPrimary },
  value: { ...type.rowValue, color: colors.textSecondary }
}))
