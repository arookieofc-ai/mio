import { useState, type ReactNode } from 'react'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import { composerInputStylesSheet } from '../../../../components/composer-input/composer-input-styles'
import {
  mobileNativeChatComposerSkillStylesSheet,
  type MobileNativeChatComposerFieldProps
} from './mobile-native-chat-composer-field-skill'
import { imageMarkersAt, type ImageMarkerSpan } from './mobile-bot-prompt-lines'
import { radii } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'

function withoutHeightCap<T extends { maxHeight?: unknown }>({ maxHeight: _cap, ...style }: T) {
  return style
}

/** The draft's attached-photo markers drawn as pills; a marker cut by the span's edge stays text. */
function MarkedText({
  text,
  from,
  to,
  markers,
  pill
}: {
  text: string
  from: number
  to: number
  markers: readonly ImageMarkerSpan[]
  pill: TextStyle
}): ReactNode {
  const parts: ReactNode[] = []
  let at = from
  for (const marker of markers) {
    if (marker.start < at) {
      continue
    }
    if (marker.start >= to || marker.end > to) {
      break
    }
    if (marker.start > at) {
      parts.push(text.slice(at, marker.start))
    }
    parts.push(
      <Text key={marker.start} style={pill}>
        {text.slice(marker.start, marker.end)}
      </Text>
    )
    at = marker.end
  }
  if (at < to) {
    parts.push(text.slice(at, to))
  }
  return parts
}

function TokenText({
  text,
  to = text.length,
  skillToken,
  markers,
  pill
}: {
  text: string
  to?: number
  skillToken: string | null
  markers: readonly ImageMarkerSpan[]
  pill: TextStyle
}) {
  const skillStyles = useThemedStyles(mobileNativeChatComposerSkillStylesSheet)
  if (!skillToken || !text.startsWith(skillToken)) {
    return <MarkedText text={text} from={0} to={to} markers={markers} pill={pill} />
  }
  return (
    <>
      <Text style={skillStyles.token}>{skillToken}</Text>
      <MarkedText text={text} from={skillToken.length} to={to} markers={markers} pill={pill} />
    </>
  )
}

// A styled copy drawn over the field while the field's own text is hidden.
// Dictation never writes the field: that would end the keyboard's own dictation or IME input.
export function MobileNativeChatComposerFieldCopy({
  value,
  skillToken,
  dictationPreview,
  imageCount = 0,
  fieldHeight,
  scrollTop
}: Pick<MobileNativeChatComposerFieldProps, 'value' | 'skillToken' | 'dictationPreview'> & {
  /** Attached photos; each `[Image #N]` naming one draws as a pill. */
  imageCount?: number
  fieldHeight: number
  scrollTop: number
}) {
  const skillStyles = useThemedStyles(mobileNativeChatComposerSkillStylesSheet)
  const pillStyles = useThemedStyles(pillStylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)
  const [heardEnd, setHeardEnd] = useState(0)
  // The copy grows past the field's height cap so it can be shifted; the frame clips it.
  const copyStyle = withoutHeightCap(StyleSheet.flatten(composerInputStyles.messageText) ?? {})
  const shown = dictationPreview
    ? `${dictationPreview.before}${dictationPreview.text}${dictationPreview.after}`
    : value
  const markers = imageMarkersAt(shown, imageCount)
  // While dictating, the line holding the newest word sits at the field's bottom, whatever the draft holds after it.
  const shift = dictationPreview ? Math.min(0, fieldHeight - heardEnd) : -scrollTop
  const beforeEnd = dictationPreview?.before.length ?? 0
  const heardTo = beforeEnd + (dictationPreview?.text.length ?? 0)
  return (
    <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
      <Text style={[copyStyle, { transform: [{ translateY: shift }] }]}>
        {dictationPreview ? (
          <>
            <TokenText
              text={shown}
              to={beforeEnd}
              skillToken={skillToken}
              markers={markers}
              pill={pillStyles.imagePill}
            />
            <Text style={skillStyles.dictationPreview}>{shown.slice(beforeEnd, heardTo)}</Text>
            <MarkedText
              text={shown}
              from={heardTo}
              to={shown.length}
              markers={markers}
              pill={pillStyles.imagePill}
            />
          </>
        ) : (
          <TokenText
            text={value}
            skillToken={skillToken}
            markers={markers}
            pill={pillStyles.imagePill}
          />
        )}
      </Text>
      {dictationPreview ? (
        <Text
          style={[copyStyle, styles.measure]}
          onLayout={(event) => setHeardEnd(event.nativeEvent.layout.height)}
        >
          {dictationPreview.before}
          {dictationPreview.text}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  measure: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0
  }
})

const pillStylesSheet = themedStyleSheet((colors) => ({
  imagePill: {
    backgroundColor: colors.bgRaised,
    borderColor: colors.borderSubtle,
    borderRadius: radii.pill,
    borderWidth: 1,
    color: colors.textMuted,
    overflow: 'hidden'
  }
}))
