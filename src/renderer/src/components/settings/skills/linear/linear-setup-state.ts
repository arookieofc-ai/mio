import type { IntegrationStatusTone } from '@/components/integrations/presentation/integration-status-pill'

export type TaskProviderReadiness = {
  connected: boolean
  checking: boolean
  unavailable?: boolean
  /** Linear only — agent skill install. Other providers leave this undefined. */
  skillInstalled?: boolean
  skillChecking?: boolean
  /** The scan could not vouch for `skillInstalled: false`: an unread root, or an error before any answer. */
  skillUnverifiable?: boolean
  visible: boolean
}

export type TaskProviderSetupStatus =
  | 'checking'
  | 'ready'
  | 'connect-required'
  | 'skill-required'
  | 'skill-unverified'
  | 'unavailable'
  | 'hidden'
  | 'incomplete'

export const TASK_PROVIDER_SETUP_STATUS_TONE: Record<
  TaskProviderSetupStatus,
  IntegrationStatusTone
> = {
  checking: 'neutral',
  ready: 'connected',
  hidden: 'neutral',
  'connect-required': 'attention',
  'skill-required': 'attention',
  'skill-unverified': 'attention',
  unavailable: 'attention',
  incomplete: 'attention'
}

function isTaskProviderChecking(readiness: TaskProviderReadiness): boolean {
  return readiness.checking || readiness.skillChecking === true
}

export function getTaskProviderCompletedSteps(readiness: TaskProviderReadiness): {
  completed: number
  total: number
} {
  const skillRequired = readiness.skillInstalled !== undefined
  const total = skillRequired ? 3 : 2
  let completed = 0
  if (readiness.connected) {
    completed += 1
  }
  if (skillRequired && readiness.skillInstalled) {
    completed += 1
  }
  if (readiness.visible) {
    completed += 1
  }
  return { completed, total }
}

function isTaskProviderReady(readiness: TaskProviderReadiness): boolean {
  if (isTaskProviderChecking(readiness) || readiness.unavailable) {
    return false
  }
  const { completed, total } = getTaskProviderCompletedSteps(readiness)
  return completed === total
}

export function getTaskProviderSetupStatus(
  readiness: TaskProviderReadiness
): TaskProviderSetupStatus {
  if (!readiness.visible) {
    return 'hidden'
  }
  if (isTaskProviderChecking(readiness)) {
    return 'checking'
  }
  if (readiness.unavailable) {
    return 'unavailable'
  }
  if (isTaskProviderReady(readiness)) {
    return 'ready'
  }
  if (!readiness.connected) {
    return 'connect-required'
  }
  if (readiness.skillUnverifiable) {
    return 'skill-unverified'
  }
  if (readiness.skillInstalled === false) {
    return 'skill-required'
  }
  return 'incomplete'
}
