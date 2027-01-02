import { hostUnionArms } from '../../../../src/shared/validation/zod-salvage'

// Pin the platform set to Node’s union so additions/removals fail typechecking.
export const NODE_PLATFORM_NAMES = hostUnionArms<NodeJS.Platform>({
  aix: true,
  android: true,
  darwin: true,
  freebsd: true,
  haiku: true,
  linux: true,
  openbsd: true,
  sunos: true,
  win32: true,
  cygwin: true,
  netbsd: true
})

const NODE_PLATFORMS = new Map<string, NodeJS.Platform>(
  NODE_PLATFORM_NAMES.map((name) => [name, name])
)

export function readMobileRuntimeHostPlatform(statusResult: unknown): NodeJS.Platform | null {
  if (!statusResult || typeof statusResult !== 'object' || !('hostPlatform' in statusResult)) {
    return null
  }
  const { hostPlatform } = statusResult
  return typeof hostPlatform === 'string' ? (NODE_PLATFORMS.get(hostPlatform) ?? null) : null
}
