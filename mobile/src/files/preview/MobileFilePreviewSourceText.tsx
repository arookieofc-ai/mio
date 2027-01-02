import { useEffect, useMemo, useRef } from 'react'
import { ScrollView, Text, type ScrollViewInstance } from 'react-native'
import { MobileSyntaxSegments } from '../../components/code-presentation/MobileSyntaxSegments'
import { formatPreviewByteLength } from './mobile-file-preview-response'
import {
  scrollOffsetForPreviewLine,
  textSelectionForLocation,
  type MobileFilePreviewLineColumn
} from './mobile-file-preview-line-column'
import { markChangedDiffWords } from '../../../../src/shared/native-chat/tools/native-chat-diff-words'
import { buildMobileFilePreviewSyntax } from './mobile-file-preview-syntax'
import { filePreviewStylesSheet } from './mobile-file-preview-styles'
import { useMobileTranslation, useMobileUiLocale } from '../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../theme/themed-styles'

export function MobileFilePreviewSourceText({
  relativePath,
  content,
  truncated,
  byteLength,
  lineColumn
}: {
  relativePath: string
  content: string
  truncated?: boolean
  byteLength?: number
  lineColumn?: MobileFilePreviewLineColumn | null
}) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  const t = useMobileTranslation()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const revealedRef = useRef(false)
  const initialLine = lineColumn?.line
  const syntax = useMemo(
    () => buildMobileFilePreviewSyntax(relativePath, content),
    [content, relativePath]
  )

  const segments = useMemo(() => {
    if (!lineColumn?.rangeEnd) {
      return syntax.segments
    }
    const range = textSelectionForLocation(content, lineColumn)
    return range.end > range.start
      ? markChangedDiffWords(syntax.segments, [range])
      : syntax.segments
  }, [syntax, content, lineColumn])

  useEffect(() => {
    revealedRef.current = false
  }, [content, initialLine, relativePath])

  const revealInitialLine = () => {
    if (!initialLine || revealedRef.current) {
      return
    }
    revealedRef.current = true
    scrollRef.current?.scrollTo({
      y: scrollOffsetForPreviewLine(initialLine),
      animated: false
    })
  }

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.textContent}
      onContentSizeChange={revealInitialLine}
    >
      {truncated ? (
        <MobileFilePreviewTruncatedNote byteLength={byteLength ?? content.length} />
      ) : null}
      <Text
        selectable
        style={styles.textPreview}
        accessibilityLabel={t('files.filePreviewSourceText.previewLabel', 'File preview')}
      >
        <MobileSyntaxSegments segments={segments} changedStyle={styles.sourceRange} />
      </Text>
    </ScrollView>
  )
}

export function MobileFilePreviewTruncatedNote({ byteLength }: { byteLength: number }) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  return (
    <Text style={styles.truncatedNote}>
      {t('files.filePreviewSourceText.truncatedNote', 'Preview truncated. File size: {{size}}.', {
        size: formatPreviewByteLength(byteLength, t, locale)
      })}
    </Text>
  )
}
