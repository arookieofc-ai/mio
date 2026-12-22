import { describe, expect, it } from 'vitest'
import {
  appRailDragId,
  appRailToolOrderKey,
  arrangeAppRailEntries,
  arrangeUnifiedAppRailItems,
  extractOrderedRailToolIds,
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

  it('arranges docked tools in one unified rail and lets tools sit above workspaces without id collisions', () => {
    const entries = ['workspaces', 'chat', 'tasks'] as const
    const tools = [{ id: 'source-control' }, { id: 'explorer' }, { id: 'workspaces' }]

    // Unsaved tools append after AppRail entries even when entries have a custom saved order.
    expect(
      arrangeUnifiedAppRailItems(entries, tools, ['tasks', 'workspaces']).map(
        (item) => item.orderKey
      )
    ).toEqual([
      'tasks',
      'workspaces',
      'chat',
      'tool:source-control',
      'tool:explorer',
      'tool:workspaces'
    ])

    // Moving Explorer above Workspaces keeps both namespaces distinct and preserves order.
    const moved = reorderAppRailOrder(
      ['workspaces', 'chat', 'tasks', 'tool:source-control', 'tool:explorer', 'tool:workspaces'],
      [],
      appRailToolOrderKey('explorer'),
      'workspaces'
    )
    expect(moved).toEqual([
      'tool:explorer',
      'workspaces',
      'chat',
      'tasks',
      'tool:source-control',
      'tool:workspaces'
    ])
    expect(
      arrangeUnifiedAppRailItems(entries, tools, moved ?? []).map((item) => item.orderKey)
    ).toEqual(moved)
    expect(
      extractOrderedRailToolIds(moved ?? [], ['source-control', 'explorer', 'workspaces'])
    ).toEqual(['explorer', 'source-control', 'workspaces'])
  })

  it('namespaces bot-surface tool order keys separately from workspace tools and appends external drops without target', () => {
    expect(appRailToolOrderKey('explorer', false)).toBe('tool:explorer')
    expect(appRailToolOrderKey('explorer', true)).toBe('tool:bot:explorer')
    expect(
      placeAppRailOrder(['workspaces', 'chat'], ['workspaces', 'chat'], 'tool:checks')
    ).toEqual(['workspaces', 'chat', 'tool:checks'])
    expect(
      placeAppRailOrder(['workspaces', 'chat'], ['workspaces', 'chat'], 'tool:checks', 'workspaces')
    ).toEqual(['tool:checks', 'workspaces', 'chat'])
  })
})
