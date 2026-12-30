import { useRouter } from 'expo-router'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { PickerModal } from '../../components/sheets/PickerModal'
import type { HostProfile } from '../../host-catalog/host-profile'
import { useConnectedHostPicker } from '../../host-catalog/selection/use-connected-host-picker'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useOpenMobileTasks } from '../../tasks/use-open-mobile-tasks'
import { lastVisitedHostId } from '../../worktree/navigation/last-visited-worktree-by-host'
import { useHomeTabOrder } from './home-tab-order'
import type { HomeBarItemId, HomeTabId } from './home-tabs'
import { HomeMoreSheet } from './HomeMoreSheet'
import { MobileHomeTabBar, type HomeTabBadges } from './MobileHomeTabBar'

/** Home's tab bar, its More sheet, and what each destination opens. */
export function MobileHomeNavigation(props: {
  focused: boolean
  active: HomeTabId
  bottomInset: number
  agentsBadge: number
  botsBadge: number
  activityBadge: number
  connectedHosts: HostProfile[]
  onSelect: (tab: HomeTabId) => void
}) {
  const { agentsBadge, botsBadge, activityBadge, connectedHosts, onSelect } = props
  const t = useMobileTranslation()
  const router = useRouter()
  const order = useHomeTabOrder()
  const [moreOpen, setMoreOpen] = useState(false)
  const afterMore = useRef<{ id: 'tasks' | 'settings'; hostIds: string } | null>(null)
  const openTasks = useOpenMobileTasks()
  const tasksPicker = useConnectedHostPicker(connectedHosts)
  const navigationRequest = useRef(0)
  const badges = useMemo<HomeTabBadges>(
    () => ({ agents: agentsBadge, bots: botsBadge, activity: activityBadge }),
    [agentsBadge, botsBadge, activityBadge]
  )

  const hostIds = useMemo(
    () => JSON.stringify(connectedHosts.map((host) => host.id)),
    [connectedHosts]
  )
  useLayoutEffect(
    () => () => {
      navigationRequest.current++
    },
    [props.focused, props.active, hostIds]
  )

  const open = (id: HomeBarItemId | 'settings') => {
    const request = ++navigationRequest.current
    if (id === 'settings') {
      router.push('/settings')
    } else if (id === 'tasks') {
      if (connectedHosts.length === 0) {
        Alert.alert(t('home.more.tasksNeedsComputer', 'Connect a computer to see its tasks'))
      } else {
        // The computer last used, else ask; the others' tasks are in their own page's menu.
        void lastVisitedHostId().then((lastId) => {
          if (request !== navigationRequest.current) {
            return
          }
          const last = connectedHosts.find((host) => host.id === lastId)
          tasksPicker.pickHost(openTasks, last ? [last] : connectedHosts)
        })
      }
    } else {
      onSelect(id)
    }
  }

  const openFromMore = useCallback(
    (id: HomeBarItemId | 'settings') => {
      if (id === 'settings' || id === 'tasks') {
        // A picker, alert or screen follows, and iOS can't present it over the sheet.
        afterMore.current = { id, hostIds }
      } else {
        onSelect(id)
      }
      setMoreOpen(false)
    },
    [onSelect, hostIds]
  )
  const closeMore = useCallback(() => setMoreOpen(false), [])

  return (
    <>
      <MobileHomeTabBar
        order={order}
        active={props.active}
        bottomInset={props.bottomInset}
        badges={badges}
        moreOpen={moreOpen}
        onSelect={open}
        onMore={() => {
          navigationRequest.current++
          setMoreOpen(true)
        }}
      />
      <HomeMoreSheet
        visible={moreOpen}
        order={order}
        active={props.active}
        bottomInset={props.bottomInset}
        badges={badges}
        onOpen={openFromMore}
        onClose={closeMore}
        onAfterClose={() => {
          const next = afterMore.current
          afterMore.current = null
          if (next && next.id !== 'settings' && next.hostIds !== hostIds) {
            Alert.alert(t('home.more.hostsChanged', 'Connected computers changed. Try again.'))
          } else if (next) {
            open(next.id)
          }
        }}
      />
      <PickerModal
        title={t('home.listFooter.openTasksOn', 'Open Tasks on')}
        {...tasksPicker.pickerProps}
      />
    </>
  )
}
