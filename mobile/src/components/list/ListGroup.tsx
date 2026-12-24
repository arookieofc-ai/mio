import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { Check, ChevronDown, ChevronRight, ChevronsUpDown } from 'lucide-react-native'
import { DisclosureChevron } from './DisclosureChevron'
import { MiddleClippedText } from './MiddleClippedText'
import { triggerSelection } from '../../platform/haptics/haptics'
import { feedback, radii, spacing, typography, type MobilePalette } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { sectionHeaderStylesSheet } from './section-header-styles'

export const LIST_ROW_PADDING = spacing.lg
export const LIST_LEADING_SLOT = 24
/** Where hairlines start in a group whose rows carry a leading icon, so they line up with the text. */
export const LIST_LEADING_INSET = LIST_ROW_PADDING + LIST_LEADING_SLOT + spacing.md

function groupedListTitleStyle(color: string) {
  return { fontSize: 13, fontWeight: '500' as const, color }
}

/** The heading over a group's first row in a list drawer. */
export function listDrawerHeadingStyles(colors: MobilePalette) {
  return {
    header: { paddingHorizontal: LIST_ROW_PADDING, paddingBottom: spacing.sm },
    title: groupedListTitleStyle(colors.textSecondary),
    subtitle: { fontSize: typography.metaSize, color: colors.textMuted, marginTop: 2 }
  }
}

type ListGroupProps = {
  children: ReactNode
  separatorInset?: number
  /** Each row on its own surface, spaced apart instead of split by hairlines. */
  cards?: boolean
  style?: StyleProp<ViewStyle>
}

/** Rows on one rounded surface with hairlines between them; the group draws the separators, never the rows. */
export function ListGroup({
  children,
  separatorInset = LIST_ROW_PADDING,
  cards = false,
  style
}: ListGroupProps) {
  const styles = useThemedStyles(stylesSheet)
  const rows = Children.toArray(children).filter(isValidElement)
  if (cards) {
    return (
      <View style={[styles.cards, style]}>
        {rows.map((row) => (
          <View key={String(row.key)} style={styles.group}>
            {row}
          </View>
        ))}
      </View>
    )
  }
  return (
    <View style={[styles.group, style]}>
      {rows.map((row, index) => (
        <Fragment key={String(row.key)}>
          {index > 0 ? <View style={[styles.separator, { marginLeft: separatorInset }]} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  cards: { gap: spacing.sm },
  group: {
    borderRadius: radii.surface,
    backgroundColor: colors.sheetGroup,
    overflow: 'hidden'
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle
  }
}))

// Kept beside ListGroup: as its own module it costs the page bundle a shared chunk under the asset ceiling.
type SectionHeaderProps = {
  title: string
  /** How many rows the section holds, drawn right after the title: "acme-web 4". */
  count?: number
  /** Inline after the title and optional count. */
  titleAccessory?: ReactNode
  /** Keep the disclosure row height while the toggle is absent. */
  disclosureBand?: boolean
  /** What a screen reader says for the header; the title by default. */
  accessibilityLabel?: string
  /** A small mark before the title, e.g. the agent a section belongs to. */
  icon?: ReactNode
  /** Right-aligned words inside the header, e.g. "Optional"; read as part of it. */
  trailing?: ReactNode
  /** A control at the header's end, e.g. a + button: its own screen-reader stop, outside the toggle. */
  action?: ReactNode
  /** Makes the header a disclosure button whose chevron turns with the state. */
  expanded?: boolean
  onToggle?: () => void
  /** Less space above, for the first section under a header. */
  first?: boolean
  /** Cut a long title in the middle, for a path whose end is the part that differs. */
  clipMiddle?: boolean
  /** Enlarged 16 pt Semibold primary heading used for Bot Items groups. */
  variant?: 'default' | 'prominent'
}

/** A section's label above a ListGroup: 13 pt by default, or 16 pt Semibold with variant="prominent". */
export function SectionHeader({
  title,
  count,
  titleAccessory,
  disclosureBand,
  accessibilityLabel,
  icon,
  trailing,
  action,
  expanded,
  onToggle,
  first = false,
  clipMiddle = false,
  variant = 'default'
}: SectionHeaderProps) {
  const colors = useMobileColors()
  const s = useThemedStyles(sectionHeaderStylesSheet)
  const prominent = variant === 'prominent'
  const titleStyle = prominent ? s.lg : s.title
  const label = (
    <>
      {icon}
      <View style={s.pair}>
        {clipMiddle ? (
          <MiddleClippedText style={titleStyle}>{title}</MiddleClippedText>
        ) : (
          <Text style={titleStyle} numberOfLines={1}>
            {title}
          </Text>
        )}
        {count !== undefined ? <Text style={s.count}>{count}</Text> : null}
        {titleAccessory}
      </View>
      {typeof trailing === 'string' ? <Text style={s.title}>{trailing}</Text> : trailing}
    </>
  )
  if (onToggle === undefined) {
    const labeled = accessibilityLabel !== undefined
    return (
      <View style={[s.header, disclosureBand && s.band, first && s.first]}>
        <View
          style={s.label}
          accessible={labeled}
          accessibilityRole={labeled ? 'header' : undefined}
          accessibilityLabel={accessibilityLabel}
        >
          {label}
        </View>
        {action}
      </View>
    )
  }
  const open = expanded === true
  // Toggle, action and chevron are siblings so a screen reader reaches the action; each fills the 44 pt band.
  const band = [s.band, prominent && s.lgBand, first && s.first]
  return (
    <View style={[s.header, s.row]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.label, ...band, pressed && s.pressed]}
      >
        {label}
      </Pressable>
      {action ? <View style={band}>{action}</View> : null}
      <Pressable
        onPress={onToggle}
        accessible={false}
        tabIndex={-1}
        importantForAccessibility="no-hide-descendants"
        style={({ pressed }) => [...band, pressed && s.pressed]}
      >
        <DisclosureChevron expanded={open} collapsedDeg={-90} expandedDeg={0}>
          <ChevronDown size={15} color={colors.textMuted} strokeWidth={2.2} />
        </DisclosureChevron>
      </Pressable>
    </View>
  )
}

// Kept beside ListGroup for the same reason as SectionHeader: one module, one page chunk.
type ListRowProps = {
  title: string
  /** The title is a sentence (a fact, a message) and wraps rather than cutting off. */
  wrapTitle?: boolean
  subtitle?: string
  /** The subtitle is code, e.g. a command, and is set in the monospace face. */
  subtitleMono?: boolean
  /** A subtitle that is a status to act on, e.g. "Needs sign-in", in its tone's colour. */
  subtitleColor?: string
  /** A status after the subtitle on its line, in its tone's colour: "Daily at 9 AM · Needs sign-in". */
  subtitleNote?: { text: string; color: string }
  /** A status before the subtitle, in its tone's colour, kept when a long subtitle cuts: "Checks failed · acme-web #482". */
  subtitleLead?: { text: string; color: string }
  /** A muted mark in a fixed-width column before the title, e.g. a step's number. */
  marker?: string
  /** A muted mark inline before the title, e.g. an item's `#35`, so titles keep one start. */
  titlePrefix?: string
  /** Lines the subtitle may take before it cuts; two by default. */
  subtitleLines?: number
  /** A small mark before the subtitle, e.g. the agent a row runs. */
  subtitleIcon?: ReactNode
  /** Richer content under the title, e.g. usage bars or a coloured status line. */
  detail?: ReactNode
  /** A slot for an icon or a status dot, 24 pt wide or as wide as its content. */
  leading?: ReactNode
  /** The current value in grey, e.g. "This computer". */
  value?: string
  /** A value that is a status, e.g. "2 failing", in its tone's colour. */
  valueColor?: string
  /** A small mark before the value, e.g. an agent's logo. */
  valueIcon?: ReactNode
  /** Anything after the value: a switch, a badge, a spinner. */
  accessory?: ReactNode
  /** Draws a chevron: the row opens a picker or another screen. */
  navigates?: boolean
  picker?: boolean
  /** Draws a check: the row is the picked option. */
  selected?: boolean
  /** A checkbox row that draws its own tick: its state for screen readers. */
  checked?: boolean
  destructive?: boolean
  /** An action, not a setting (e.g. "Open sign-in page"): the title in the accent, like Home's "Pair a desktop". */
  accent?: boolean
  /** Something new to read: the title bolder. */
  strong?: boolean
  onPress?: () => void
  onLongPress?: () => void
  disabled?: boolean
  /** Working on a press: stops taking taps without the disabled dimming. */
  busy?: boolean
  accessibilityLabel?: string
  accessibilityRole?: 'button' | 'link' | 'radio' | 'checkbox' | 'switch'
  testID?: string
}

/** One row of a grouped list: 48 pt, or 60 with a subtitle, with a trailing value, chevron or check. */
export function ListRow({
  title,
  wrapTitle = false,
  subtitle,
  subtitleMono = false,
  subtitleColor,
  subtitleNote,
  subtitleLead,
  marker,
  titlePrefix,
  subtitleLines = 2,
  subtitleIcon,
  detail,
  leading,
  value,
  valueColor,
  valueIcon,
  accessory,
  navigates = false,
  picker = false,
  selected,
  checked,
  destructive = false,
  accent = false,
  strong = false,
  onPress,
  onLongPress,
  disabled = false,
  busy = false,
  accessibilityLabel,
  accessibilityRole,
  testID
}: ListRowProps) {
  const colors = useMobileColors()
  const listRowStyles = useThemedStyles(listRowStylesSheet)
  const inertState = { disabled: disabled || busy, ...(busy && { busy }) }
  const rowStyle = [
    listRowStyles.row,
    subtitle !== undefined && listRowStyles.rowTwoLine,
    disabled && listRowStyles.disabled
  ]
  const main = (
    <View style={listRowStyles.main}>
      <Text
        style={[
          listRowStyles.title,
          subtitle !== undefined && listRowStyles.titleEmphasis,
          strong && listRowStyles.titleStrong,
          destructive && listRowStyles.titleDestructive,
          accent && listRowStyles.titleAccent
        ]}
        numberOfLines={wrapTitle ? undefined : 1}
      >
        {titlePrefix !== undefined ? (
          <Text style={listRowStyles.titlePrefix}>{`${titlePrefix} `}</Text>
        ) : null}
        {title}
      </Text>
      {subtitle !== undefined ? (
        <WithIcon icon={subtitleIcon}>
          <Text
            style={[
              listRowStyles.subtitle,
              subtitleMono && listRowStyles.subtitleMono,
              subtitleColor !== undefined && { color: subtitleColor }
            ]}
            numberOfLines={subtitleLines}
          >
            {subtitleLead ? (
              <>
                <Text style={{ color: subtitleLead.color }}>{subtitleLead.text}</Text>
                {' · '}
              </>
            ) : null}
            {subtitle}
            {subtitleNote ? (
              <Text style={{ color: subtitleNote.color }}>{` · ${subtitleNote.text}`}</Text>
            ) : null}
          </Text>
        </WithIcon>
      ) : null}
      {detail}
    </View>
  )
  const content = (
    <>
      {leading !== undefined ? <View style={listRowStyles.leading}>{leading}</View> : null}
      {marker !== undefined ? (
        <View style={listRowStyles.marked}>
          <Text style={[listRowStyles.title, listRowStyles.marker]} numberOfLines={1}>
            {marker}
          </Text>
          {main}
        </View>
      ) : (
        main
      )}
      {value !== undefined ? (
        <WithIcon icon={valueIcon} shrink>
          <Text
            style={[listRowStyles.value, valueColor !== undefined && { color: valueColor }]}
            numberOfLines={1}
          >
            {value}
          </Text>
        </WithIcon>
      ) : null}
      {accessory}
      {selected ? <Check size={17} color={colors.textPrimary} strokeWidth={2.4} /> : null}
      {selected === false ? <View style={listRowStyles.checkSpace} /> : null}
      {picker ? <ChevronsUpDown size={14} color={colors.textMuted} strokeWidth={2.2} /> : null}
      {navigates ? <ChevronRight size={15} color={colors.textMuted} strokeWidth={2.2} /> : null}
    </>
  )
  if (onPress === undefined) {
    return (
      <View style={rowStyle} testID={testID}>
        {content}
      </View>
    )
  }
  return (
    <Pressable
      onPress={() => {
        // Picking a new option ticks; re-tapping the picked one or opening a screen doesn't.
        if (selected === false) {
          triggerSelection()
        }
        onPress()
      }}
      onLongPress={onLongPress}
      delayLongPress={onLongPress ? 400 : undefined}
      disabled={inertState.disabled}
      accessibilityRole={accessibilityRole ?? (selected === undefined ? 'button' : 'radio')}
      accessibilityLabel={accessibilityLabel ?? (value ? `${title}, ${value}` : title)}
      accessibilityState={
        selected === undefined
          ? { ...inertState, ...(checked !== undefined && { checked }) }
          : { ...inertState, checked: selected, selected }
      }
      testID={testID}
      style={({ pressed }) => [...rowStyle, pressed && listRowStyles.pressed]}
    >
      {content}
    </Pressable>
  )
}

function WithIcon({
  icon,
  shrink = false,
  children
}: {
  icon: ReactNode
  shrink?: boolean
  children: ReactNode
}) {
  const listRowStyles = useThemedStyles(listRowStylesSheet)
  if (icon === undefined || icon === null) {
    return <>{children}</>
  }
  return (
    <View style={[listRowStyles.withIcon, shrink && listRowStyles.shrink]}>
      {icon}
      {children}
    </View>
  )
}

const rowNumberText = (color: string) => ({ color, fontVariant: ['tabular-nums' as const] })

const listRowStylesSheet = themedStyleSheet((colors) => ({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: LIST_ROW_PADDING,
    paddingVertical: spacing.sm
  },
  rowTwoLine: { minHeight: 60 },
  // A translucent wash: bgRaised matches sheetGroup in dark, so it would not show.
  pressed: { backgroundColor: colors.translucentFill },
  disabled: { opacity: feedback.disabledOpacity },
  leading: { minWidth: LIST_LEADING_SLOT, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minWidth: 0, gap: 2 },
  marked: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start' },
  marker: { minWidth: 48, paddingRight: spacing.sm, ...rowNumberText(colors.textMuted) },
  title: { fontSize: 15, color: colors.textPrimary },
  titleEmphasis: { fontWeight: '500' },
  titlePrefix: rowNumberText(colors.textMuted),
  titleStrong: { fontWeight: '700' },
  titleDestructive: { color: colors.statusRed },
  titleAccent: { color: colors.accentBlue },
  subtitle: { fontSize: 13, color: colors.textSecondary, flexShrink: 1 },
  subtitleMono: { fontFamily: typography.monoFamily },
  value: { fontSize: 15, color: colors.textSecondary, flexShrink: 1, maxWidth: 180 },
  checkSpace: { width: 17 },
  withIcon: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minWidth: 0 },
  shrink: { flexShrink: 1 }
}))
