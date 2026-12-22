import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { Fragment, useCallback, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { HOME_ROW_TEXT_INSET, homeListStylesSheet } from '../home/home-list-styles'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { HostProfile } from '../host-catalog/host-profile'
import {
  isDisclosureOpen,
  toggleDisclosure
} from '../worktree/agent-lineage/agent-child-disclosure'
import type { AgentListSection } from './agent-list-model'
import type { AgentListRow } from './agent-list-rows'
import { MobileAgentListRow, WORKER_INDENT, workersKey } from './MobileAgentListRow'

export type AgentListRowHandlers = Readonly<{
  onOpen: (row: AgentListRow) => void
  onLongPress: (row: AgentListRow) => void
  onSetRead: (rows: readonly AgentListRow[], read: boolean) => void
  onClear: (rows: readonly AgentListRow[]) => void
}>

type ShownRow = { row: AgentListRow; key: string; workersOpen?: boolean; top?: boolean }

/** One inset group of agent rows, with each coordinator's workers and an optional idle fold. */
export function MobileAgentListRows(props: {
  handlers: AgentListRowHandlers
  rows: readonly AgentListRow[]
  idleRows?: readonly AgentListRow[]
  footer: AgentListSection['footer']
  nameDesktop: boolean
  hosts: readonly HostProfile[]
  /** Stored rows draw no state, so their dots fade in when the live read lands (Feed's Active). */
  staleStateEmpty?: boolean
  /** Each top-level row's drawn height, by row key; workers shown under it are not included. */
  onRowLayout?: (key: string, height: number) => void
  /** Remembers the idle fold per list. */
  idleKey?: string
  /** The one-line rows Sessions shares with Workspaces. */
  simple?: boolean
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const homeListStyles = useThemedStyles(homeListStylesSheet)
  const styles = useThemedStyles(stylesSheet)
  const { onRowLayout } = props
  // Disclosures live in a module cache so they survive remounts; this only redraws after a toggle.
  const [, setRevision] = useState(0)
  const toggle = useCallback((key: string) => {
    toggleDisclosure(key)
    setRevision((revision) => revision + 1)
  }, [])
  const idleKey = `agents:idle:${props.idleKey ?? ''}`
  const idleOpen = isDisclosureOpen(idleKey)
  const idleRows = props.idleRows ?? []
  const hostById = new Map(props.hosts.map((host) => [host.id, host]))
  const withWorkers = (rows: readonly AgentListRow[], prefix: string) =>
    rows.flatMap((row): ShownRow[] => {
      const key = `${prefix}${row.key}`
      const workersOpen = row.workers.length > 0 ? isDisclosureOpen(workersKey(row)) : undefined
      const workers = workersOpen
        ? row.workers.map((worker) => ({ row: worker, key: `${key}>${worker.key}` }))
        : []
      return [{ row, key, workersOpen, top: true }, ...workers]
    })
  const renderRows = (items: readonly ShownRow[], separateFirst: boolean) =>
    items.map((item, index) => (
      <Fragment key={item.key}>
        {index > 0 || separateFirst ? (
          <View
            style={[
              homeListStyles.separator,
              { marginLeft: HOME_ROW_TEXT_INSET + item.row.depth * WORKER_INDENT }
            ]}
          />
        ) : null}
        <View
          onLayout={
            onRowLayout && item.top
              ? (event) => onRowLayout(item.row.key, event.nativeEvent.layout.height)
              : undefined
          }
        >
          <MobileAgentListRow
            row={item.row}
            host={hostById.get(item.row.hostId) ?? null}
            footer={props.footer}
            nameDesktop={props.nameDesktop}
            workersOpen={item.workersOpen}
            onToggleWorkers={toggle}
            handlers={props.handlers}
            staleStateEmpty={props.staleStateEmpty}
            visibilityKey={item.key}
            simple={props.simple}
          />
        </View>
      </Fragment>
    ))
  return (
    <View style={homeListStyles.group}>
      {renderRows(withWorkers(props.rows, ''), false)}
      {idleRows.length > 0 ? (
        <>
          {props.rows.length > 0 ? <View style={homeListStyles.separator} /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: idleOpen }}
            style={({ pressed }) => [styles.foldRow, pressed && homeListStyles.rowPressed]}
            onPress={() => toggle(idleKey)}
          >
            {idleOpen ? (
              <ChevronDown size={15} color={colors.textMuted} />
            ) : (
              <ChevronRight size={15} color={colors.textMuted} />
            )}
            <Text style={styles.foldLabel}>
              {t('agents.list.idleCount', '{{count}} idle', { count: idleRows.length })}
            </Text>
          </Pressable>
          {idleOpen ? renderRows(withWorkers(idleRows, 'idle>'), true) : null}
        </>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  foldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    paddingLeft: HOME_ROW_TEXT_INSET - 4,
    paddingRight: spacing.lg
  },
  foldLabel: { fontSize: 14, color: colors.textSecondary }
}))
