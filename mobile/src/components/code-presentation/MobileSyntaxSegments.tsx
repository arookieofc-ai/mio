import { Text, type TextStyle } from 'react-native'
import type {
  MobileSyntaxSegment,
  MobileSyntaxTokenKind
} from '../../files/session-documents/mobile-file-syntax'
import { themedStyleSheet, useThemedStyles, type ThemedStyles } from '../../theme/themed-styles'

export function MobileSyntaxSegments({
  segments,
  changedStyle
}: {
  segments: readonly (MobileSyntaxSegment & { changed?: boolean })[]
  changedStyle?: TextStyle
}) {
  const syntaxTokenStyles = useThemedStyles(syntaxTokenStylesSheet)
  let offset = 0
  return (
    <>
      {segments.map((segment) => {
        if (!segment.text) {
          return null
        }
        const start = offset
        offset += segment.text.length
        return (
          <Text
            key={start}
            style={[syntaxTokenStyles[segment.kind], segment.changed && changedStyle]}
          >
            {segment.text}
          </Text>
        )
      })}
    </>
  )
}

const syntaxTextColor = (color: string): TextStyle => ({ color })

const syntaxTokenStylesSheet: ThemedStyles<Record<MobileSyntaxTokenKind, TextStyle>> =
  themedStyleSheet((colors) => ({
    plain: syntaxTextColor(colors.textPrimary),
    comment: syntaxTextColor(colors.syntaxComment),
    keyword: syntaxTextColor(colors.syntaxKeyword),
    string: syntaxTextColor(colors.syntaxString),
    number: syntaxTextColor(colors.syntaxNumber),
    type: syntaxTextColor(colors.syntaxType),
    function: syntaxTextColor(colors.syntaxFunction),
    variable: syntaxTextColor(colors.syntaxVariable),
    meta: syntaxTextColor(colors.syntaxMeta),
    tag: syntaxTextColor(colors.syntaxTag)
  }))
