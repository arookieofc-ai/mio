import {
  BACKGROUND_TASK_COPY as EN,
  type BackgroundTaskCopyId,
  type BackgroundTaskSay
} from '../../../../../../src/shared/agent-status/presentation/background-tasks/background-task-copy'
import type { Translate } from '../../../../i18n/mobile-i18n'
import {
  hasMobileCountedKey,
  translateMobileCountedCopy,
  type MobileCountedCopyId
} from '../../../../i18n/mobile-counted-copy'

type CountedId = MobileCountedCopyId<typeof EN>

const COUNT_KEYS: Record<Exclude<CountedId, `state${string}`>, string> = {
  countAgents: 'session.backgroundTask.countAgents',
  countShell: 'session.backgroundTask.countShell',
  countMonitors: 'session.backgroundTask.countMonitors',
  countWorkflows: 'session.backgroundTask.countWorkflows',
  countTasks: 'session.backgroundTask.countTasks',
  headerTotal: 'session.backgroundTask.headerTotalCount'
}

const STATE_KEYS: Record<Extract<CountedId, `state${string}`>, string> = {
  stateWorkingCount: 'session.backgroundTask.stateWorkingCount',
  stateMonitoringCount: 'session.backgroundTask.stateMonitoringCount',
  stateWaitingCount: 'session.backgroundTask.stateWaitingCount',
  stateBlockedCount: 'session.backgroundTask.stateBlockedCount',
  stateDoneCount: 'session.backgroundTask.stateDoneCount',
  stateIdleCount: 'session.backgroundTask.stateIdleCount',
  stateUnverifiableCount: 'session.backgroundTask.stateUnverifiableCount'
}

export function mobileBackgroundTaskSay(t: Translate): BackgroundTaskSay {
  return (id, values) => {
    const count = values?.count
    const countValues = count === undefined ? undefined : { count }
    const phraseValues = values?.value0 === undefined ? undefined : { value0: values.value0 }
    const stateValues = { ...phraseValues, count }
    if (hasMobileCountedKey(COUNT_KEYS, id)) {
      return translateMobileCountedCopy(t, COUNT_KEYS[id], EN[id], count, countValues)
    }
    if (hasMobileCountedKey(STATE_KEYS, id)) {
      return translateMobileCountedCopy(t, STATE_KEYS[id], EN[id], count, stateValues)
    }
    const copy = {
      monitoring: () => t('session.backgroundTask.monitoring', 'Monitoring background tasks'),
      stop: () => t('session.backgroundTask.stop', 'Stop'),
      stopTask: () => t('session.backgroundTask.stopTask', 'Stop {{value0}}', phraseValues),
      stopAll: () => t('session.backgroundTask.stopAll', 'Stop background tasks'),
      agent: () => t('session.backgroundTask.agent', 'Background agent'),
      workflow: () => t('session.backgroundTask.workflow', 'Background workflow'),
      command: () => t('session.backgroundTask.command', 'Background command'),
      monitor: () => t('session.backgroundTask.monitor', 'Background monitor'),
      task: () => t('session.backgroundTask.task', 'Background task'),
      detailsUnavailable: () =>
        t(
          'session.backgroundTask.detailsUnavailable',
          'Task details are unavailable for this session.'
        ),
      outputFile: () => t('session.backgroundTask.outputFile', 'Output: {{value0}}', phraseValues),
      countShellCommandOne: () =>
        t('session.backgroundTask.countShellCommandOne', '1 shell command'),
      stateWorking: () => t('session.backgroundTask.stateWorking', 'working'),
      stateMonitoring: () => t('session.backgroundTask.stateMonitoring', 'monitoring'),
      stateWaiting: () => t('session.backgroundTask.stateWaiting', 'waiting'),
      stateBlocked: () => t('session.backgroundTask.stateBlocked', 'blocked'),
      stateDone: () => t('session.backgroundTask.stateDone', 'done'),
      stateIdle: () => t('session.backgroundTask.stateIdle', 'stopped'),
      stateUnverifiable: () => t('session.backgroundTask.stateUnverifiable', 'status unavailable'),
      reasonWaiting: () => t('session.backgroundTask.reasonWaiting', 'needs approval'),
      reasonBlocked: () => t('session.backgroundTask.reasonBlocked', 'failed'),
      groupAgents: () => t('session.backgroundTask.groupAgents', 'Agents'),
      groupShell: () => t('session.backgroundTask.groupShell', 'Shell'),
      groupMonitors: () => t('session.backgroundTask.groupMonitors', 'Monitors'),
      groupWorkflows: () => t('session.backgroundTask.groupWorkflows', 'Workflows'),
      groupTasks: () => t('session.backgroundTask.groupTasks', 'Tasks')
    } satisfies Record<Exclude<BackgroundTaskCopyId, CountedId>, () => string>
    return copy[id]()
  }
}
