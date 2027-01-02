import {
  AUTOMATION_RUN_FAILURE_COPY as EN,
  type AutomationRunFailureCode
} from '../../../src/shared/automations/history/automation-run-failure-copy'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileAutomationRun } from './automation-reply-schema'

export function automationRunStatusLabel(status: string, t: Translate): string {
  const runStatusLabels: Record<string, string> = {
    pending: t('automations.mobile.pending', 'Pending'),
    dispatching: t('automations.mobile.starting', 'Starting'),
    dispatched: t('automations.mobile.dispatched', 'Dispatched'),
    completed: t('automations.mobile.completed', 'Completed'),
    skipped_precheck: t('automations.mobile.skippedPrecheck', 'Skipped · precheck'),
    skipped_missed: t('automations.mobile.skippedMissedSchedule', 'Skipped · missed schedule'),
    skipped_unavailable: t(
      'automations.mobile.skippedHostUnavailable',
      'Skipped · host unavailable'
    ),
    skipped_needs_interactive_auth: t(
      'automations.mobile.skippedSignInNeeded',
      'Skipped · sign-in needed'
    ),
    dispatch_failed: t('automations.mobile.couldNotStart', 'Could not start')
  }
  return runStatusLabels[status] ?? t('automations.mobile.unknownResult', 'Unknown result')
}
export function automationDate(
  timestamp: number | null | undefined,
  t: Translate,
  locale: string,
  timezone?: string
): string {
  if (timestamp == null) {
    return t('automations.mobile.notReported', 'Not reported')
  }
  try {
    return new Date(timestamp).toLocaleString(locale, {
      ...(timezone ? { timeZone: timezone } : {}),
      dateStyle: 'medium',
      timeStyle: 'short'
    })
  } catch {
    return new Date(timestamp).toLocaleString(locale)
  }
}
export function runMatchesOutcome(run: MobileAutomationRun, outcome: string): boolean {
  if (outcome === 'all') {
    return true
  }
  if (outcome === 'skipped') {
    return run.status.startsWith('skipped_')
  }
  if (outcome === 'active') {
    return ['pending', 'dispatching', 'dispatched'].includes(run.status)
  }
  return run.status === outcome
}

// One whole sentence per non-ready setup state; unknown states keep the stored English.
const SETUP_STATE_COPY: Record<string, (t: Translate) => string> = {
  'not-set-up': (t) =>
    t(
      'automations.runFailures.projectSetupState.notSetUp',
      'The project is not set up on the selected automation host.'
    ),
  'setting-up': (t) =>
    t(
      'automations.runFailures.projectSetupState.settingUp',
      'The project is still being set up on the selected automation host.'
    ),
  error: (t) =>
    t(
      'automations.runFailures.projectSetupState.error',
      'Project setup failed on the selected automation host.'
    ),
  unsupported: (t) =>
    t(
      'automations.runFailures.projectSetupState.unsupported',
      'The selected automation host does not support this project.'
    )
}

// null = unusable params; caller shows the stored English `error`.
type FailureCopy = (params: MobileAutomationRun['errorParams'], t: Translate) => string | null

const COPY: Record<AutomationRunFailureCode, string | FailureCopy> = {
  noDispatchHost: 'automations.runFailures.noDispatchHost',
  unevaluableSchedule: 'automations.runFailures.unevaluableSchedule',
  noRunnableHost: 'automations.runFailures.noRunnableHost',
  wslMoveInProgress: 'automations.runFailures.wslMoveInProgress',
  wslMoveOwnedByHost: 'automations.runFailures.wslMoveOwnedByHost',
  managedHostServer: (params, t) => {
    const host = params?.host
    return typeof host === 'string'
      ? t('automations.runFailures.managedHostServer', EN.managedHostServer, { host })
      : null
  },
  missedGraceWindow: 'automations.runFailures.missedGraceWindow',
  targetMissing: 'automations.runFailures.targetMissing',
  targetReplaced: 'automations.runFailures.targetReplaced',
  workspaceHostAmbiguous: 'automations.runFailures.workspaceHostAmbiguous',
  legacyTwinHosts: 'automations.runFailures.legacyTwinHosts',
  targetUnavailable: 'automations.runFailures.targetUnavailable',
  remoteSchedulingUnavailable: 'automations.runFailures.remoteSchedulingUnavailable',
  projectSetupMissing: 'automations.runFailures.projectSetupMissing',
  projectSetupNotReady: (params, t) => {
    const state = params?.setupState
    return typeof state === 'string' && Object.hasOwn(SETUP_STATE_COPY, state)
      ? SETUP_STATE_COPY[state](t)
      : null
  },
  targetSetupMismatch: 'automations.runFailures.targetSetupMismatch',
  repoUnavailable: 'automations.runFailures.repoUnavailable',
  repoDetached: 'automations.runFailures.repoDetached',
  projectPathChanged: 'automations.runFailures.projectPathChanged',
  automationChanged: 'automations.runFailures.automationChanged',
  destinationChanged: 'automations.runFailures.destinationChanged',
  hooksReviewBlocked: 'automations.runFailures.hooksReviewBlocked',
  agentNeverStarted: 'automations.runFailures.agentNeverStarted',
  agentNoCompletion: 'automations.runFailures.agentNoCompletion',
  agentInterrupted: 'automations.runFailures.agentInterrupted',
  watchTimedOut: 'automations.runFailures.watchTimedOut',
  wslDistroStopped: (params, t) => {
    const distro = params?.distro
    return typeof distro === 'string'
      ? t('automations.runFailures.wslDistroStopped', EN.wslDistroStopped, { distro })
      : null
  },
  botsOff: 'automations.runFailures.botsOff',
  botsOffByTeam: 'automations.runFailures.botsOffByTeam',
  botMissing: 'automations.runFailures.botMissing',
  botFolderMissing: 'automations.runFailures.botFolderMissing',
  botPaused: (params, t) => {
    const bot = params?.bot
    return typeof bot === 'string'
      ? t('automations.runFailures.botPaused', EN.botPaused, { bot })
      : null
  }
}

function isAutomationRunFailureCode(code: unknown): code is AutomationRunFailureCode {
  return typeof code === 'string' && Object.hasOwn(COPY, code)
}

/** Old records and older hosts omit the code; newer hosts may send unknown codes. Both show `error`. */
export function automationRunErrorText(
  run: Pick<MobileAutomationRun, 'error' | 'errorCode' | 'errorParams'>,
  t: Translate
): string | null {
  if (run.error === null || !isAutomationRunFailureCode(run.errorCode)) {
    return run.error
  }
  const code = run.errorCode
  const copy = COPY[code]
  const params = run.errorParams
  return (typeof copy === 'string' ? t(copy, EN[code]) : copy(params, t)) ?? run.error
}
