import type { DivergingScenario } from './prelude-checkpoints'
import type { RecordingScenario, ScenarioStep } from './recording-scenario'

// The sibling timeout (their default 30-second deadline, as the goldens record), the disconnect and the client
// cutover all end these before their replies arrive.

export function bindCompletions(steps: readonly ScenarioStep[]): ScenarioStep[] {
  return steps.flatMap((step): ScenarioStep[] =>
    'complete' in step
      ? [
          {
            bind: `lifecycle-${step.complete}`,
            request: step.complete,
            params: step.params,
            site: step.site,
            transport: step.transport,
            optional: step.optional
          },
          { ...step, complete: `lifecycle-${step.complete}` }
        ]
      : [step]
  )
}

export function lifecycleSchedules(
  base: RecordingScenario,
  action: 'reset' | 'unmount' | 'blur'
): DivergingScenario[] {
  const completions = base.steps.flatMap((step, index) => ('complete' in step ? [index] : []))
  return completions.flatMap((index, occurrence) =>
    ['before', 'after'].map((side) => {
      const insertion = index + (side === 'after' ? 1 : 0)
      const steps = [...base.steps]
      steps.splice(
        insertion,
        0,
        { action, id: `lifecycle-${action}` },
        { checkpoint: 'lifecycle-boundary' }
      )
      if (action === 'unmount') {
        steps.push({ action: 'remount', id: 'remount' }, { checkpoint: 'remounted' })
      }
      return {
        divergence: bindCompletions(base.steps.slice(0, insertion)).length,
        scenario: {
          ...base,
          id: `${base.id}.${action}-${side}-${occurrence + 1}`,
          schedules: [`${action}-${side}-${occurrence + 1}`],
          ...(base.lineage
            ? {
                lineage: {
                  ...base.lineage,
                  schedule: `${action}-${side}`,
                  site: base.steps[index]?.site
                }
              }
            : {}),
          steps: bindCompletions(steps)
        }
      }
    })
  )
}
