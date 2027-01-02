import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import type { MobileFilePreviewLineColumn } from './mobile-file-preview-line-column'
import { textSelectionForLocation } from './mobile-file-preview-line-column'
import { filePreviewStylesSheet } from './mobile-file-preview-styles'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../theme/themed-styles'

export type MobileFilePreviewEditableSourceProps = {
  title: string
  draftContent: string
  lineColumn: MobileFilePreviewLineColumn | null
  saveError?: string
  onDraftChange: (content: string) => void
}

export function MobileFilePreviewEditableSource({
  title,
  draftContent,
  lineColumn,
  saveError,
  onDraftChange
}: MobileFilePreviewEditableSourceProps) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  const t = useMobileTranslation()
  const selectionTargetKey = lineColumn ? JSON.stringify([title, lineColumn]) : ''
  const [revealedTargetKey, setRevealedTargetKey] = useState('')
  const selection =
    lineColumn && selectionTargetKey !== revealedTargetKey
      ? textSelectionForLocation(draftContent, lineColumn)
      : undefined

  return (
    <View style={styles.editContainer}>
      {saveError ? <Text style={styles.saveErrorText}>{saveError}</Text> : null}
      <TextInput
        style={styles.editInput}
        value={draftContent}
        onChangeText={onDraftChange}
        multiline
        textAlignVertical="top"
        autoCapitalize="none"
        autoCorrect={false}
        selection={selection}
        onSelectionChange={() => setRevealedTargetKey(selectionTargetKey)}
        accessibilityLabel={t('files.filePreviewEditableSource.editorLabel', '{{title}} editor', {
          title
        })}
      />
    </View>
  )
}
