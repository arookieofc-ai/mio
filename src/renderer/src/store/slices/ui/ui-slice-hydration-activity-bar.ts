import {
  DEFAULT_ACTIVITY_BAR_POSITION,
  type ActivityBarPosition,
  type ActivityBarSideById
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import { shallow } from 'zustand/shallow'
import { preserveStringArrayIdentity } from './ui-slice-hydration-array-identity'

// The unified editor-first workbench always docks tool rails vertically on the sides.
export function sanitizeActivityBarPosition(_position: unknown): ActivityBarPosition {
  return DEFAULT_ACTIVITY_BAR_POSITION
}

export function sanitizeActivityBarArrangement(
  ui: {
    activityBarOrder?: unknown
    activityBarBotOrder?: unknown
    activityBarHidden?: unknown
    appRailOrder?: unknown
    activityBarPosition?: unknown
    activityBarSideById?: unknown
  },
  current: {
    activityBarOrder: string[]
    activityBarBotOrder: string[]
    activityBarHidden: string[]
    appRailOrder: string[]
    activityBarSideById: ActivityBarSideById
  }
): {
  activityBarOrder: string[]
  activityBarBotOrder: string[]
  activityBarHidden: string[]
  appRailOrder: string[]
  activityBarPosition: ActivityBarPosition
  activityBarSideById: ActivityBarSideById
} {
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  const sideById =
    ui.activityBarSideById && typeof ui.activityBarSideById === 'object'
      ? Object.fromEntries(
          Object.entries(ui.activityBarSideById).filter(
            ([, side]) => side === 'left' || side === 'right'
          )
        )
      : {}
  return {
    activityBarPosition: sanitizeActivityBarPosition(ui.activityBarPosition),
    activityBarSideById: shallow(current.activityBarSideById, sideById)
      ? current.activityBarSideById
      : sideById,
    activityBarOrder:
      preserveStringArrayIdentity(current.activityBarOrder, strings(ui.activityBarOrder)) ?? [],
    activityBarBotOrder:
      preserveStringArrayIdentity(current.activityBarBotOrder, strings(ui.activityBarBotOrder)) ??
      [],
    activityBarHidden:
      preserveStringArrayIdentity(current.activityBarHidden, strings(ui.activityBarHidden)) ?? [],
    appRailOrder: preserveStringArrayIdentity(current.appRailOrder, strings(ui.appRailOrder)) ?? []
  }
}
