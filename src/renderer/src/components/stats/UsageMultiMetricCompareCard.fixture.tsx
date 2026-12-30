import { defineFixture } from '../../component-fixtures/component-fixture'
import { UsageMultiMetricCompareCard } from './UsageMultiMetricCompareCard'
import type { UsageMultiMetricDayInput } from './usage-multi-metric-model'

const baseTokens = [
  8_400_000, 9_900_000, 7_200_000, 11_800_000, 6_100_000, 12_600_000, 10_200_000, 9_100_000,
  13_400_000, 8_800_000
]

const cachedShares = [0.58, 0.72, 0.51, 0.64, 0.49, 0.75, 0.61, 0.7, 0.55, 0.68]

const days: UsageMultiMetricDayInput[] = baseTokens.map((totalTokens, index) => ({
  day: `2026-11-${String(index + 1).padStart(2, '0')}`,
  totalTokens,
  cachedTokens: Math.round(totalTokens * cachedShares[index]),
  activityCount: null,
  estimatedCostUsd: null
}))

const fullMetrics: UsageMultiMetricDayInput[] = days.map((day, index) => ({
  ...day,
  activityCount: 4 + ((index * 3) % 9),
  estimatedCostUsd: 12.4 + index * 1.35
}))

const withGap: UsageMultiMetricDayInput[] = days.map((day, index) =>
  index === 3 || index === 5 || index === 7 ? { ...day, cachedTokens: null } : day
)

export const daily = defineFixture({
  width: 960,
  render: () => <UsageMultiMetricCompareCard days={days} />
})

export const allMetrics = defineFixture({
  width: 960,
  render: () => <UsageMultiMetricCompareCard days={fullMetrics} />
})

export const costHidden = defineFixture({
  width: 960,
  render: () => <UsageMultiMetricCompareCard days={fullMetrics} />,
  interact: (frame) => {
    frame.querySelector<HTMLElement>('[data-overlay-key="cost"]')?.click()
  }
})

export const cachedGap = defineFixture({
  width: 960,
  render: () => <UsageMultiMetricCompareCard days={withGap} />,
  interact: (frame) => {
    frame.querySelector<HTMLButtonElement>('[data-metric-tab="cached"]')?.click()
  }
})

export const empty = defineFixture({
  width: 960,
  render: () => <UsageMultiMetricCompareCard days={[]} />
})

export const flat = defineFixture({
  width: 960,
  render: () => (
    <UsageMultiMetricCompareCard
      days={days.map((day) => ({ ...day, totalTokens: 5_000_000, cachedTokens: 2_000_000 }))}
    />
  )
})

export const narrow = defineFixture({
  width: 360,
  render: () => <UsageMultiMetricCompareCard days={fullMetrics} />
})
