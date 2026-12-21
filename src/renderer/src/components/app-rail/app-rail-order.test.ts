import { describe, expect, it } from 'vitest'
import {
  appRailDragId,
  arrangeAppRailEntries,
  isAppRailOrderOnlyDragId,
  parseAppRailDragId,
  placeAppRailOrder,
  reorderAppRailOrder
} from './app-rail-order'
import { APP_RAIL_BOTS_DOCK_ID } from '@/app-shell/workspace-docking'

describe('app-rail-order', () => {
  it('uses APP_RAIL_BOTS_DOCK_ID for bots and distinguishes order-only rail drags', () => {
    expect(appRailDragId('bots')).toBe(APP_RAIL_BOTS_DOCK_ID)
    expect(parseAppRailDragId(APP_RAIL_BOTS_DOCK_ID)).toBe('bots')
    expect(parseAppRailDragId(appRailDragId('workspaces'))).toBe('workspaces')
    expect(parseAppRailDragId('explorer')).toBeNull()
    expect(isAppRailOrderOnlyDragId(appRailDragId('workspaces'))).toBe(true)
    expect(isAppRailOrderOnlyDragId(APP_RAIL_BOTS_DOCK_ID)).toBe(false)
    expect(isAppRailOrderOnlyDragId('explorer')).toBe(false)
  })

  it('preserves saved relative order while anchoring newly enabled entries in default order', () => {
    expect(
      arrangeAppRailEntries(
        ['workspaces', 'chat', 'workbench', 'tasks', 'automations', 'skills', 'mobile'],
        ['chat', 'workspaces', 'mobile', 'tasks']
      )
    ).toEqual(['chat', 'workbench', 'workspaces', 'mobile', 'tasks', 'automations', 'skills'])
  })

  it('reorders visible entries without losing hidden or folded slots in saved order', () => {
    const next = reorderAppRailOrder(
      ['workspaces', 'chat', 'workbench', 'tasks'],
      ['workspaces', 'chat', 'skills', 'workbench', 'tasks', 'mobile'],
      'tasks',
      'workspaces'
    )
    expect(next).toEqual(['tasks', 'workspaces', 'skills', 'chat', 'workbench', 'mobile'])
  })

  it('places Bots at a target rail slot when returning from a tool dock', () => {
    expect(
      placeAppRailOrder(
        ['workspaces', 'chat', 'workbench', 'tasks'],
        ['workspaces', 'chat', 'workbench', 'tasks', 'mobile'],
        'bots',
        'workbench'
      )
    ).toEqual(['workspaces', 'chat', 'bots', 'workbench', 'tasks', 'mobile'])
  })
})
