import { describe, expect, it } from 'vitest'
import {
  appRailToolOrderKey,
  arrangeAppRailEntries,
  arrangeUnifiedAppRailItems,
  extractOrderedRailToolIds,
  placeAppRailOrder,
  reorderAppRailOrder
} from './app-rail-order'

describe('app-rail-order', () => {
  it('preserves saved relative order while anchoring newly enabled entries in default order', () => {
    expect(
      arrangeAppRailEntries(
        ['workspaces', 'chat', 'workbench', 'tasks', 'artifacts', 'skills', 'plugins'],
        ['chat', 'workspaces', 'plugins', 'tasks']
      )
    ).toEqual(['chat', 'workbench', 'workspaces', 'plugins', 'tasks', 'artifacts', 'skills'])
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
