import {
  readDataAccountsSnapshot,
  readStreamDataAccountsSnapshot,
  type AccountsSnapshot,
  type RuntimeAccountServices
} from './runtime-account-snapshots'
import { readRuntimeAccountsSnapshot } from './runtime-account-snapshot'
import type { ManagedDataRoster } from '../../../../shared/agent-accounts/managed-account-types'

export function readRuntimeAccountSnapshot(
  services: RuntimeAccountServices
): Promise<AccountsSnapshot> {
  return readRuntimeAccountsSnapshot(services, () => readDataAccountsSnapshot())
}

export function readRuntimeAccountStreamSnapshot(
  services: RuntimeAccountServices
): Promise<AccountsSnapshot> {
  return readRuntimeAccountsSnapshot(services, readStreamDataAccountsSnapshot)
}

export function readRuntimeDataAccountsSnapshot(): ManagedDataRoster {
  return readDataAccountsSnapshot()
}
