import { useRef, type RefObject } from 'react'
import { ActivityIndicator, Platform, Pressable, Text, View, type HostInstance } from 'react-native'
import { Plus } from 'lucide-react-native'
import { summarizeBotPreview } from '../../../src/shared/bots/bot-collapsed-preview'
import type { BotsListEndLine, Section } from '../worktree/workspace-list/workspace-list-types'
import { pressedStyle, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SectionHeader } from '../components/list/ListGroup'
import { AgentSpinner } from '../agents/presentation/AgentSpinner'
import { agentRowStateDecaysAfter } from '../../../src/shared/agent-status/presentation/agent-row-decay-state'
import { useSharedNowSnapshot } from '../hooks/use-now'
import { useReduceMotion } from '../platform/accessibility/use-reduced-motion'
import { MobileBotNeedsYouCount } from './MobileBotRowBadges'
import { BOT_LANE } from './BotFace'
import { mobileBotRowNeedsYou } from './mobile-bot-row-line'

function useNeedsYouCount(needs: readonly NonNullable<Section['botPreview']>[number]['needs'][]) {
  const canExpire = needs.some(({ agents }) =>
    agents.some(
      (row) =>
        (row.state === 'blocked' || row.state === 'waiting') &&
        agentRowStateDecaysAfter(row) !== undefined
    )
  )
  return useSharedNowSnapshot(
    30_000,
    (now) =>
      needs.reduce((sum, fact) => sum + mobileBotRowNeedsYou(fact.line, fact.agents, now), 0),
    canExpire
  )
}

/** The Bots section's header: the same header as a project's, with "+" before its chevron. */
export function MobileBotsSectionHeader({
  section,
  collapsed: savedCollapsed,
  pending,
  onToggle,
  onNew
}: {
  section: Section
  collapsed: boolean
  pending: boolean
  onToggle: () => void
  /** Gets the "+" so a menu can drop from it. */
  onNew: ((anchor: RefObject<HostInstance | null>) => void) | null
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const reducedMotion = useReduceMotion()
  const addRef = useRef<HostInstance | null>(null)
  const facts = section.botPreview ?? []
  const count = section.count ?? facts.length
  const loading = section.loading === true
  const busy = pending || loading
  const canCollapse = count > 0
  const collapsed = canCollapse && savedCollapsed
  const preview = summarizeBotPreview(facts)
  // Folded, the rows' own Needs you counts add up here; else whether any works. Unfolded, the rows say it.
  const needsYou = useNeedsYouCount(facts.map((bot) => bot.needs))
  const mark = !collapsed ? null : needsYou > 0 ? (
    <MobileBotNeedsYouCount count={needsYou} />
  ) : preview.working > 0 ? (
    <AgentSpinner status="working" />
  ) : null
  const indicator = busy ? (
    reducedMotion ? (
      <Text style={styles.loadingLabel}>{t('bots.section.loadingShort', 'Loading…')}</Text>
    ) : (
      <View style={styles.spinnerSlot}>
        <ActivityIndicator
          size={Platform.OS === 'ios' ? 'small' : SPINNER_SIZE}
          color={colors.textMuted}
          style={Platform.OS === 'ios' ? styles.iosSpinner : undefined}
        />
      </View>
    )
  ) : null
  // Outside the header's toggle, so VoiceOver reaches it as its own button.
  const action = onNew ? (
    <Pressable
      ref={addRef}
      onPress={() => onNew(addRef)}
      accessibilityRole="button"
      accessibilityLabel={t('bots.new.title', 'New bot')}
      style={({ pressed }) => [styles.add, pressed && pressedStyle]}
    >
      <Plus size={HEADER_ICON_SIZE} color={colors.textSecondary} />
    </Pressable>
  ) : undefined
  const summaryLabel = t(
    'bots.section.summary',
    '{{title}}, {{total}} bots, {{attention}} need you, {{unread}} unread, {{working}} working',
    {
      title: section.title,
      total: preview.total,
      attention: needsYou,
      unread: preview.unread,
      working: preview.working
    }
  )
  const loadingStatus = t('bots.section.loadingStatus', 'Loading bots…')
  const accessibilityLabel = loading
    ? count > 0
      ? `${summaryLabel}, ${loadingStatus}`
      : loadingStatus
    : summaryLabel
  return (
    <SectionHeader
      title={t('bots.section.title', 'Bots')}
      variant="prominent"
      titleAccessory={indicator}
      trailing={mark}
      action={action}
      accessibilityLabel={accessibilityLabel}
      // A list with no bot has nothing to fold.
      expanded={canCollapse ? !collapsed : undefined}
      onToggle={canCollapse ? onToggle : undefined}
    />
  )
}

/** Quiet lines after the last bot: no bots yet, or a computer whose bots can't list. */
export function MobileBotsListEnd({
  lines,
  underRows
}: {
  lines: readonly BotsListEndLine[]
  /** Under bot rows, the lines start where their names do; else where the header's title does. */
  underRows: boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={[styles.end, underRows && styles.endUnderRows]}>
      {lines.map((line) => (
        <Text key={line.key} style={styles.endLine}>
          {line.text}
        </Text>
      ))}
    </View>
  )
}

/** "Show {n} more" after a long Bots list's first bots, which lists the rest. */
export function MobileBotsShowMore({ hidden, onPress }: { hidden: number; onPress: () => void }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('bots.list.showMoreBots', 'Show {{count}} more bots', {
        count: hidden,
        defaultValue_one: 'Show {{count}} more bot'
      })}
      style={({ pressed }) => [styles.showMore, pressed && styles.showMorePressed]}
    >
      <Text style={styles.showMoreText}>
        {t('bots.list.showMore', 'Show {{count}} more', { count: hidden })}
      </Text>
    </Pressable>
  )
}

const HEADER_ICON_SIZE = 16
const SPINNER_SIZE = 14

// Where a bot row's name starts: its padding, its face's lane and the gap.
const BOT_ROW_TEXT_INSET = spacing.lg + BOT_LANE + spacing.md
// A 44 pt target around the 18 pt header line that leaves the header's height alone.
const ADD_TARGET = 44
const ADD_OVERHANG = -(ADD_TARGET - type.sectionHeader.lineHeight) / 2

const stylesSheet = themedStyleSheet((colors) => ({
  // Pulled in at the sides, so the drawn "+" sits 12 pt from the chevron.
  add: {
    width: ADD_TARGET,
    height: ADD_TARGET,
    marginVertical: ADD_OVERHANG,
    marginHorizontal: -spacing.sm,
    alignItems: 'center',
    justifyContent: 'center'
  },
  spinnerSlot: {
    alignSelf: 'center',
    width: SPINNER_SIZE,
    height: SPINNER_SIZE,
    alignItems: 'center',
    justifyContent: 'center'
  },
  iosSpinner: { transform: [{ scale: SPINNER_SIZE / 20 }] },
  end: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.md
  },
  endUnderRows: { paddingLeft: BOT_ROW_TEXT_INSET },
  endLine: { ...type.footnote, color: colors.textSecondary },
  loadingLabel: { ...type.footnote, color: colors.textMuted, alignSelf: 'center', flexShrink: 1 },
  // A quiet row under the bots: its words start where their names do, and it presses like a row.
  showMore: {
    minHeight: 44,
    justifyContent: 'center',
    paddingLeft: BOT_ROW_TEXT_INSET,
    paddingRight: spacing.lg
  },
  showMorePressed: { backgroundColor: colors.translucentFill },
  showMoreText: { ...type.footnote, color: colors.textSecondary }
}))
