import { createHash } from 'node:crypto'

export function identityDigest(identity: string): string {
  return createHash('sha256').update(identity).digest('hex')
}

export function consoleIdentity(
  server: unknown,
  accountId: unknown,
  orgId: unknown
): string | undefined {
  if (typeof server !== 'string' || !server || typeof accountId !== 'string' || !accountId) {
    return undefined
  }
  return identityDigest(JSON.stringify([server.replace(/\/+$/, ''), accountId, orgId || '']))
}
