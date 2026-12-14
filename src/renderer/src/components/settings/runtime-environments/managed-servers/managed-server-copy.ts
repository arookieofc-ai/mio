import type {
  MiodManagedPendingMigrationRow,
  MiodManagedRuntimeStatus
} from '../../../../../../shared/remote-runtime/miod-lifecycle/miod-managed-runtime'
import type { MiodMigrationBlocker } from '../../../../../../shared/miod-migration/miod-migration-preflight'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  MIOD_HOST_NEWER_DEFERRAL_CODE,
  MIOD_UPDATE_WSL_MOVE_RUNNING_CODE
} from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import { dependencyKindLabel } from './managed-server-dependency-kinds'

export function migrationPhaseLabel(
  phase: MiodManagedPendingMigrationRow['phase'],
  t: Translate = translate
): string {
  switch (phase) {
    case 'source-fenced':
      return t('auto.components.settings.managedServers.phase.fenced', 'Host locked')
    case 'destination-staged':
      return t('auto.components.settings.managedServers.phase.staged', 'Copy staged')
    case 'destination-committed':
      return t('auto.components.settings.managedServers.phase.committed', 'Copy committed')
    case 'source-retired':
      return t('auto.components.settings.managedServers.phase.retired', 'Finished')
  }
}

export function deferredUpdateVersionLabel(version: string, t: Translate): string {
  return t(
    'auto.components.settings.managedServers.row.deferredVersion',
    'Update to {{version}} deferred.',
    { version }
  )
}

export function recoveryLabel(
  recovery: NonNullable<MiodManagedRuntimeStatus['recovery']>,
  t: Translate = translate
): string {
  switch (recovery.operation) {
    case 'activate':
      return t(
        'auto.components.settings.managedServers.recovery.activate',
        'An update was interrupted'
      )
    case 'rollback':
      return t(
        'auto.components.settings.managedServers.recovery.rollback',
        'A rollback was interrupted'
      )
    case 'decommission':
      return t(
        'auto.components.settings.managedServers.recovery.decommission',
        'A stop was interrupted'
      )
  }
}

/** `null` counts are unknown, never zero: the server did not answer. */
export function terminalCensusLabel(
  terminals: MiodManagedRuntimeStatus['terminals'],
  t: Translate = translate
): string {
  if (terminals.liveSessions === null) {
    return t(
      'auto.components.settings.managedServers.terminals.unknown',
      'Running terminals: unknown'
    )
  }
  return t(
    'auto.components.settings.managedServers.terminals.count',
    'Running terminals: {{count}}',
    { count: terminals.liveSessions }
  )
}

/** Copy for Update anyway; it states only what the forced update was verified to keep. */
export function forceUpdateMessage(t: Translate = translate, uncounted = false): string {
  if (uncounted) {
    return uncountedForceUpdateMessage(t)
  }
  return t(
    'auto.components.settings.managedServers.row.forceUpdate',
    'Terminals are running on this host. They keep running through the update, and their panes reconnect when Mio’s server restarts.'
  )
}

/** Copy for forcing past a terminal count nobody answered: in-process terminals end with the restart. */
export function uncountedForceUpdateMessage(t: Translate = translate): string {
  return t(
    'auto.components.settings.managedServers.row.forceUpdateUncounted',
    'Mio couldn’t count the terminals on this host. The update goes ahead only if no terminal daemon is running there, and any terminals Mio’s server runs itself will end.'
  )
}

export function conversionBlockerLabel(blocker: MiodMigrationBlocker): string {
  switch (blocker.code) {
    case 'miod_migration_target_not_found':
      return translate(
        'auto.components.settings.managedServers.blocker.notFound',
        'The SSH host is gone.'
      )
    case 'miod_migration_target_owned':
    case 'miod_migration_owner_unrecorded':
      return translate(
        'auto.components.settings.managedServers.blocker.owned',
        'Mio already runs on this SSH host.'
      )
    case 'miod_migration_direct_ssh_repositories':
    case 'miod_migration_direct_ssh_folder_workspaces':
      return translate(
        'auto.components.settings.managedServers.blocker.catalog',
        'Projects on this host cannot move yet.'
      )
    case 'miod_migration_direct_ssh_terminal_leases':
      return translate(
        'auto.components.settings.managedServers.blocker.terminals',
        'Terminals on this host are still running ({{count}}). Close them first.',
        { count: blocker.terminalLeases.length }
      )
    case 'miod_migration_saved_port_forwards':
      return translate(
        'auto.components.settings.managedServers.blocker.portForwards',
        'Saved port forwards stay with the SSH host.'
      )
    case 'miod_migration_dependent_state':
      return translate(
        'auto.components.settings.managedServers.blocker.dependents',
        'State that cannot move yet: {{kinds}}.',
        {
          kinds: blocker.dependencies
            .map((dependency) => `${dependencyKindLabel(dependency.kind)} (${dependency.count})`)
            .join(', ')
        }
      )
    case 'miod_migration_dependency_unverifiable':
      return translate(
        'auto.components.settings.managedServers.blocker.unverifiable',
        'Mio could not read its saved {{sources}}, so it cannot tell what would move.',
        { sources: blocker.sources.map(dependencyKindLabel).join(', ') }
      )
  }
}

// Main's refusal codes, grouped by what the user does next; its English `reason` never reaches UI.
const LIVE_TERMINAL_CODES = new Set([
  'miod_initial_runtime_live',
  'miod_update_strands_live_terminals',
  'miod_update_terminals_running',
  'miod_update_ends_in_process_terminals',
  'miod_rollback_orphans_live_terminals',
  'miod_rollback_strands_live_terminals',
  'miod_recovery_orphans_live_terminals',
  'miod_stop_still_running'
])
const UNVERIFIABLE_CODES = new Set([
  'miod_initial_runtime_unverifiable',
  'miod_update_terminal_census_unavailable',
  'miod_update_daemon_protocol_unverifiable',
  'miod_incumbent_identity_unverifiable',
  'miod_candidate_preflight_unanswered',
  'miod_rollback_active_identity_unverifiable',
  'miod_rollback_census_unavailable',
  'miod_rollback_daemon_protocol_unverifiable',
  'miod_rollback_snapshot_unverifiable',
  'miod_recovery_census_required',
  'miod_recovery_unverifiable',
  'miod_stop_cancel_unverifiable'
])
const MIGRATION_CODES = new Set([
  'miod_rollback_migration_in_progress',
  'miod_rollback_crosses_migration'
])

export function managedServerOutcomeLabel(
  result: {
    outcome: string
    code?: string
    verdict?: string
  },
  t: Translate = translate
): string {
  const code = result.code ?? ''
  if (code === 'miod_stop_active_environment') {
    return t(
      'auto.components.settings.managedServers.outcome.defaultServer',
      'Not done: this server is the default host for new projects. Choose another one under New projects open on before stopping it.'
    )
  }
  // Checked before verdicts: Stop reports a held host as unverifiable.
  if (code === 'miod_activation_recovery_required') {
    return t(
      'auto.components.settings.managedServers.outcome.recoveryRequired',
      'Not done: an interrupted update or stop holds this host. Use Recover or Cancel stop if Mio offers it, then try again.'
    )
  }
  if (code === 'miod_snapshot_space_insufficient') {
    return t(
      'auto.components.settings.managedServers.outcome.snapshotSpace',
      'Not done: this host has no room for the copy Mio takes before updating. Free space on the host, then try again.'
    )
  }
  if (code === 'miod_activation_policy_refused') {
    return t(
      'auto.components.settings.managedServers.outcome.policyRefused',
      'Not done: Mio won’t activate this build on this host. Check the host and update again, or update Mio first if a newer Mio last ran it.'
    )
  }
  if (code === MIOD_HOST_NEWER_DEFERRAL_CODE) {
    return t(
      'auto.components.settings.managedServers.outcome.hostNewer',
      'Not done: a newer Mio last ran this host’s server. Update Mio, then try again.'
    )
  }
  if (code === 'miod_candidate_preflight_failed') {
    return t(
      'auto.components.settings.managedServers.outcome.preflightFailed',
      'Not done: the new Mio server failed its startup check on this host, so Mio left the host as it was.'
    )
  }
  if (result.verdict === 'live' || LIVE_TERMINAL_CODES.has(code)) {
    return t(
      'auto.components.settings.managedServers.outcome.live',
      'Not done: terminals on this server are still running. Close them and try again.'
    )
  }
  if (result.verdict === 'unverifiable' || UNVERIFIABLE_CODES.has(code)) {
    return t(
      'auto.components.settings.managedServers.outcome.unverifiable',
      'Not done: Mio couldn’t confirm what is running on this server. Try again when the host is reachable.'
    )
  }
  if (code === MIOD_UPDATE_WSL_MOVE_RUNNING_CODE) {
    return t(
      'auto.components.settings.managedServers.outcome.wslMoveRunning',
      'Not done: a project is moving onto this server. Mio updates it once the move finishes.'
    )
  }
  if (MIGRATION_CODES.has(code)) {
    return t(
      'auto.components.settings.managedServers.outcome.migration',
      'Not done: a move onto this server is unfinished. Resume it first.'
    )
  }
  if (code === 'miod_outgoing_stop_incomplete') {
    return t(
      'auto.components.settings.managedServers.outcome.stopIncomplete',
      'Not done: Mio couldn’t confirm the current server exited, so it did not start the update. Check miod.log in the server’s install folder under ~/.mio-remote on the host before trying again.'
    )
  }
  if (code === 'miod_rollback_stop_incomplete') {
    return t(
      'auto.components.settings.managedServers.outcome.rollbackStopIncomplete',
      'Not done: Mio couldn’t confirm the current server exited, so it did not roll back. Check miod.log in the server’s install folder under ~/.mio-remote on the host before trying again.'
    )
  }
  if (result.outcome === 'deferred' || result.outcome === 'pending') {
    return t(
      'auto.components.settings.managedServers.outcome.deferred',
      'Not done yet: the server isn’t ready for this. Try again later.'
    )
  }
  return t(
    'auto.components.settings.managedServers.outcome.failed',
    'Mio couldn’t finish this on the server. Try again.'
  )
}
