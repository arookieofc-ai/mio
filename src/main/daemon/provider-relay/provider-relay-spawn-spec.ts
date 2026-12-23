import { basename, isAbsolute } from 'node:path'
import type {
  ProviderRelaySpawnResult,
  ProviderRelaySpawnSpec
} from '../protocol/daemon-provider-relay-protocol'

const PROVIDER_OWNER_EXECUTABLE = 'mio-provider-exec'

const launchString = (value: unknown): value is string =>
  typeof value === 'string' && !value.includes('\0')

/** Untrusted wire input: a launch only of the provider owner, with absolute paths and plain strings. */
export function validProviderRelaySpawnSpec(
  spec: ProviderRelaySpawnSpec | undefined
): spec is ProviderRelaySpawnSpec {
  return (
    !!spec &&
    launchString(spec.command) &&
    spec.command.length > 0 &&
    Array.isArray(spec.args) &&
    spec.args.every(launchString) &&
    launchString(spec.cwd) &&
    isAbsolute(spec.cwd) &&
    launchString(spec.ownerExecutable) &&
    isAbsolute(spec.ownerExecutable) &&
    basename(spec.ownerExecutable) === PROVIDER_OWNER_EXECUTABLE &&
    !!spec.env &&
    typeof spec.env === 'object' &&
    Object.entries(spec.env).every(([key, value]) => launchString(key) && launchString(value)) &&
    (spec.appVersion === undefined || typeof spec.appVersion === 'string') &&
    (spec.entryPath === undefined || typeof spec.entryPath === 'string')
  )
}

/**
 * An `unavailable` refusal that can only have happened before any spawn: the spec is one this
 * daemon could have launched and no relay of this daemon is still live or closing. Anything less
 * stays a plain refusal, which proves nothing about whether an agent started.
 */
export function refuseBeforeProviderSpawn(
  spec: ProviderRelaySpawnSpec | undefined,
  instance: string | null,
  unsettled: boolean
): ProviderRelaySpawnResult {
  const proven = !unsettled && Boolean(instance) && validProviderRelaySpawnSpec(spec)
  return proven
    ? { refused: 'unavailable', noSpawn: 'daemon-pre-spawn-refusal' }
    : { refused: 'unavailable' }
}
