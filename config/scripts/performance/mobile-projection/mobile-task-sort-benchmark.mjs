import { createMobileProjectionLoader } from './mobile-projection-loader.mjs'
import { measureMobileSort } from './mobile-sort-sampling.mjs'

const baseline = process.argv[2]
if (!baseline) {
  throw new Error(
    'Usage: node config/scripts/performance/mobile-projection/mobile-task-sort-benchmark.mjs <baseline-ref>'
  )
}
const originalFile = 'mobile/src/tasks/mobile-tasks-repository-presentation.ts'
const load = createMobileProjectionLoader(originalFile)
const file = 'mobile/src/tasks/repositories/mobile-tasks-repository-presentation.ts'
const before = await load.revision(baseline)
const after = await load.workspace(file)
const colors = await load.palette(baseline)
const repos = new Map()
const results = []
for (const count of [0, 1, 25, 1000]) {
  const items = Array.from({ length: count }, (_, index) => ({
    key: `item-${index}`,
    provider: 'github',
    title: 'task',
    subtitle: '',
    status: 'open',
    updatedAt: new Date(1700000000000 - index * 100000).toISOString(),
    source: { repoId: `repo-${index % 25}`, repoName: `Repository ${index % 25}` }
  }))
  for (const sort of ['updated', 'repository']) {
    const arms = {
      before: () =>
        [...items].sort(
          sort === 'repository'
            ? (a, b) => before.compareTasksByRepository(a, b, repos)
            : before.compareTasksByUpdated
        ),
      after: () => after.sortMobileTaskItems(items, sort, repos, colors)
    }
    results.push({ count, sort, ...measureMobileSort(arms, count) })
  }
}
console.log(
  JSON.stringify({ baseline, node: process.version, platform: process.platform, results }, null, 2)
)
