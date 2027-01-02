import { createMobileProjectionLoader } from './mobile-projection-loader.mjs'
import { measureMobileSort } from './mobile-sort-sampling.mjs'

const baseline = process.argv[2]
if (!baseline) {
  throw new Error(
    'Usage: node config/scripts/performance/mobile-projection/mobile-linear-sort-benchmark.mjs <baseline-ref>'
  )
}
const originalFile = 'mobile/src/tasks/mobile-tasks-reviewer-linear.ts'
const load = createMobileProjectionLoader(originalFile)
const file = 'mobile/src/tasks/item-detail/mobile-tasks-reviewer-linear.ts'
const before = await load.revision(baseline)
const after = await load.workspace(file)
const results = []
for (const count of [0, 1, 25, 200, 1000]) {
  const items = Array.from({ length: count }, (_, index) => ({
    id: `item-${index}`,
    identifier: `ENG-${(index * 37) % Math.max(1, count)}`,
    updatedAt: new Date(1700000000000 - index * 100000).toISOString(),
    priority: index % 5
  }))
  for (const sort of ['updated', 'identifier', 'priority']) {
    const arms = {
      before: () => [...items].sort((a, b) => before.compareLinearIssues(a, b, sort)),
      after: () => after.sortLinearIssues(items, sort)
    }
    results.push({ count, sort, ...measureMobileSort(arms, count) })
  }
}
console.log(
  JSON.stringify({ baseline, node: process.version, platform: process.platform, results }, null, 2)
)
