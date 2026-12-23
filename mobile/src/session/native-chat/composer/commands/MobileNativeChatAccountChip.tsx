import { useState } from 'react'
import { Pressable, ScrollView, Text } from 'react-native'
import { UserRound } from 'lucide-react-native'
import { BottomDrawer } from '../../../../components/bottom-drawer/BottomDrawer'
import { SheetHeader } from '../../../../components/nav-bar/SheetHeader'
import { ListGroup, ListRow } from '../../../../components/list/ListGroup'
import {
  COMPOSER_CONTROL_HIT_SLOP,
  COMPOSER_CONTROL_SIZE,
  composerInputStylesSheet
} from '../../../../components/composer-input/composer-input-styles'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { radii, spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { nativeChatAccountChoiceValue } from '../../../../../../src/shared/native-chat/input/session-options/native-chat-account-choice'
import type { NativeChatAccountChoice } from '../../../../../../src/shared/native-chat/input/session-options/native-chat-account-choice'
import type { MobileStructuredAccountPicker } from '../../usage/use-mobile-structured-account-picker'
import type { Translate } from '../../../../i18n/mobile-i18n'

function accountChoiceDetail(
  choice: NativeChatAccountChoice,
  current: boolean,
  t: Translate
): string | undefined {
  if (choice.detail) {
    return choice.detail
  }
  if (choice.disabledReason === 'signed-out') {
    return t('accounts.claude.signInRequired', 'Sign in again to use this account')
  }
  if (choice.disabledReason === 'mismatched-login') {
    return t(
      'components.native-chat.composer.accountMismatch',
      'Saved login is for another account'
    )
  }
  if (choice.disabledReason === 'unavailable') {
    return t('components.native-chat.composer.accountUnavailableHint', 'Not available on this host')
  }
  return current
    ? t('components.native-chat.composer.accountForNextMessage', 'Used for the next message')
    : undefined
}

/** Per-chat saved account pill; opening it changes only this chat's next sends. */
export function MobileNativeChatAccountChip({
  accountPicker
}: {
  accountPicker?: MobileStructuredAccountPicker | null
}): React.JSX.Element | null {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)
  const [open, setOpen] = useState(false)
  if (accountPicker === null || accountPicker === undefined) {
    return null
  }
  const currentValue = nativeChatAccountChoiceValue(accountPicker.selection)
  const selected =
    accountPicker.choices.find(
      (choice) => nativeChatAccountChoiceValue(choice.selection) === currentValue
    ) ?? accountPicker.choices[0]
  const title = t('components.native-chat.composer.account', 'Account')
  const label = selected?.label ?? title
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          'components.native-chat.composer.accountPill',
          '{{title}} {{label}}',
          {
            title,
            label
          }
        )}
        hitSlop={COMPOSER_CONTROL_HIT_SLOP}
        style={({ pressed }) => [styles.chip, pressed && composerInputStyles.pressed]}
        onPress={() => setOpen(true)}
        testID="native-chat-account-chip"
      >
        <UserRound size={15} color={colors.textPrimary} strokeWidth={2} />
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      <BottomDrawer visible={open} onClose={() => setOpen(false)}>
        <SheetHeader
          title={t(
            'components.native-chat.composer.accountForNextMessage',
            'Used for the next message'
          )}
          onClose={() => setOpen(false)}
        />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <ListGroup>
            {accountPicker.choices.map((choice) => {
              const value = nativeChatAccountChoiceValue(choice.selection)
              const current = value === currentValue
              const detail = accountChoiceDetail(choice, current, t)
              return (
                <ListRow
                  key={value}
                  title={choice.label}
                  {...(detail !== undefined ? { subtitle: detail } : {})}
                  selected={current}
                  disabled={choice.disabledReason !== undefined}
                  onPress={() => {
                    accountPicker.setSelection(choice.selection)
                    setOpen(false)
                  }}
                />
              )
            })}
          </ListGroup>
        </ScrollView>
      </BottomDrawer>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg
  },
  chip: {
    height: COMPOSER_CONTROL_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    flexShrink: 0
  },
  label: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '500'
  }
}))
