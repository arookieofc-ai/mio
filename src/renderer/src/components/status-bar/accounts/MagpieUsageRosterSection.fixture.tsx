import React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { setMagpieCachedValue } from '@/runtime/magpie/magpie-query-cache'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'
import { MagpieUsageRosterSection } from './MagpieUsageRosterSection'
import { setMagpieRosterSortMode } from './magpie-account-sorting'

const TARGET = { kind: 'local' } as const

const FIXTURE_ACCOUNTS: MagpieSubscriptionAccount[] = [
  {
    agent: 'copilot',
    user: 'ttysfse',
    plan: 'Free',
    active: true,
    on: true,
    readAt: new Date().toISOString(),
    windows: [
      {
        name: 'Chat requests',
        used: 0,
        remaining: 100,
        resetsAt: new Date(Date.now() + 16 * 24 * 3_600_000).toISOString(),
        display: null,
        unit: '%'
      }
    ]
  },
  {
    agent: 'deepai-code',
    user: 'API key ...8346',
    plan: 'free',
    active: true,
    on: true,
    readAt: new Date().toISOString(),
    windows: [
      {
        name: 'Today',
        used: 0,
        remaining: 100,
        resetsAt: new Date(Date.now() + 82 * 60_000).toISOString(),
        display: null,
        unit: '%'
      }
    ]
  },
  {
    agent: 'devin',
    user: 'arookieofc@gmail.com',
    plan: null,
    active: true,
    on: true,
    readAt: new Date().toISOString(),
    windows: [
      {
        name: '1 day',
        used: 0,
        remaining: 100,
        resetsAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
        display: null,
        unit: '%'
      }
    ]
  },
  {
    agent: 'gemini',
    user: 'arookieofc@gmail.com',
    plan: null,
    active: true,
    on: true,
    readAt: new Date().toISOString(),
    windows: []
  }
]

async function dragRowVertically(source: HTMLElement, target: HTMLElement): Promise<void> {
  const from = source.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const startX = from.left + from.width / 2
  const startY = from.top + from.height / 2
  const endX = to.left + to.width / 2
  const endY = to.top + 6
  source.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      isPrimary: true,
      pointerId: 1,
      clientX: startX,
      clientY: startY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: startX,
      clientY: startY - 12
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: endX,
      clientY: endY
    })
  )
  await new Promise((resolve) => requestAnimationFrame(resolve))
  await new Promise((resolve) => requestAnimationFrame(resolve))
  document.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      clientX: endX,
      clientY: endY
    })
  )
  await new Promise((resolve) => setTimeout(resolve, 60))
}

function RosterFrame(): React.JSX.Element {
  return (
    <div className="h-[360px] bg-background p-3">
      <DropdownMenu defaultOpen modal={false}>
        <DropdownMenuTrigger>Usage</DropdownMenuTrigger>
        <DropdownMenuContent className="w-[440px] max-w-[calc(100vw-1rem)]" align="start">
          <MagpieUsageRosterSection
            target={TARGET}
            representedProviders={[]}
            display="remaining"
            mode="verbose"
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const dragReordered = defineFixture({
  width: 480,
  setup: () => {
    setMagpieRosterSortMode('name-asc')
    setMagpieCachedValue(TARGET, 'accounts', FIXTURE_ACCOUNTS)
  },
  render: () => <RosterFrame />,
  interact: async () => {
    await new Promise((resolve) => setTimeout(resolve, 180))
    const devinTrigger = document.querySelector<HTMLElement>(
      '[data-magpie-roster-row="devin"] [data-slot="dropdown-menu-sub-trigger"]'
    )
    const copilotRow = document.querySelector<HTMLElement>('[data-magpie-roster-row="copilot"]')
    if (!devinTrigger || !copilotRow) {
      throw new Error('Expected Magpie roster rows before drag.')
    }
    await dragRowVertically(devinTrigger, copilotRow)
    const order = [...document.querySelectorAll<HTMLElement>('[data-magpie-roster-row]')].map(
      (node) => node.dataset.magpieRosterRow
    )
    if (order.join(',') !== 'devin,copilot,deepai-code,gemini') {
      throw new Error(
        `Expected reordered roster devin,copilot,deepai-code,gemini, got ${order.join(',')}`
      )
    }
  }
})
