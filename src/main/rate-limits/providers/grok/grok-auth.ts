import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { resolveGrokHomeDir } from '../../../../shared/agent-hook-listener/providers/grok/grok-session-paths'
import { activeNativeCliHome } from '../../../managed-data-accounts/service'
import {
  parseGrokAuthSession,
  isGrokAccessTokenFresh,
  type GrokAuthReadResult
} from './grok-session'
import type { GrokAccountStatus } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export {
  isGrokAccessTokenFresh,
  type GrokAuthReadResult,
  type GrokAuthSession
} from './grok-session'

export function getGrokHome(): string {
  return activeNativeCliHome('grok') ?? resolveGrokHomeDir()
}

export function getGrokAuthPath(): string {
  return join(getGrokHome(), 'auth.json')
}

export function readGrokAuthSession(): GrokAuthReadResult {
  try {
    return parseGrokAuthSession(readFileSync(getGrokAuthPath(), 'utf-8'))
  } catch (error) {
    return grokReadFailure(error)
  }
}

function grokReadFailure(error: unknown): GrokAuthReadResult {
  return isDefinitiveAbsence(error)
    ? { status: 'missing' }
    : { status: 'error', error: 'Unable to read Grok auth file' }
}

export async function getGrokAccountStatus(): Promise<GrokAccountStatus> {
  let result: GrokAuthReadResult
  try {
    result = parseGrokAuthSession(await readFile(getGrokAuthPath(), 'utf8'))
  } catch (error) {
    result = grokReadFailure(error)
  }
  const session = result.status === 'ok' ? result.session : null
  return {
    signedIn: !!session,
    tokenFresh: !!session && isGrokAccessTokenFresh(session),
    email: session?.email ?? null,
    teamId: session?.teamId ?? null,
    error: result.status === 'error' ? result.error : null
  }
}
