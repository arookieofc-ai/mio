import { pipelineTaskNode } from '../../../../../orchestration/db/tasks/pipeline-execution'
import { withRetryWorkerLaunchDefaults } from './worker-retry-launch-defaults'
import type { TaskRow } from '../../../../../orchestration/db/orchestration-records'
import type { WorkerStartInput } from './worker-start-input'

export async function withWorkerTaskLaunch(
  runtime: Parameters<typeof withRetryWorkerLaunchDefaults>[0],
  db: Parameters<typeof withRetryWorkerLaunchDefaults>[1],
  task: TaskRow | undefined,
  params: WorkerStartInput
): Promise<WorkerStartInput> {
  const retry = await withRetryWorkerLaunchDefaults(runtime, db, task?.id, params)
  const launch = task && pipelineTaskNode(db, task)?.workerLaunch
  if (!launch) {
    return retry
  }
  if (retry.terminal) {
    throw new Error('This workflow step needs a new worker with its configured agent.')
  }
  return {
    ...retry,
    agent: launch.agent,
    model: launch.model,
    ...(retry.model !== launch.model ? { effort: undefined } : {}),
    inheritedLaunchPreferences: false
  }
}
