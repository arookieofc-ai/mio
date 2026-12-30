import { join } from 'node:path'
import { stringify } from 'smol-toml'
import { createMioCloudPkceSecrets } from '../../main/mio-profiles/cloud-auth/profile-cloud-pkce'
import { serveLoopbackCallback } from '../../main/mio-profiles/cloud-auth/loopback-callback'
import { stageCredentialFile } from '../../main/credentials/credential-file-io'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import { isRecord } from '../../shared/validation/is-record'

const failed = 'Devin sign-in failed. Try again.'

// Windows builds can use the OS roaming folder even when the CLI receives a private APPDATA.
export async function signInDevinWindows(dataHome: string): Promise<void> {
  const { state, codeChallenge, codeVerifier } = createMioCloudPkceSecrets()
  let redirect = ''
  const code = await serveLoopbackCallback<string>({
    path: '/callback',
    timeoutMs: 300_000,
    successPage: 'Devin returned to Mio. Check your terminal to finish signing in.',
    errors: {
      timeout: 'Devin sign-in timed out.',
      cancelled: 'Devin sign-in cancelled.',
      unavailable: 'Could not open the local Devin sign-in callback.',
      failed
    },
    onListening(port) {
      redirect = `http://127.0.0.1:${port}/callback`
      const url = new URL('https://app.devin.ai/auth/cli/continue')
      url.search = new URLSearchParams({
        redirect_uri: redirect,
        state,
        prompt: 'select_account',
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        cli_pkce_marker: '1'
      }).toString()
      process.stderr.write(`Open this link on the Mio host to sign in to Devin:\n${url}\n`)
    },
    read(url) {
      if (url.searchParams.get('state') !== state) {
        return { kind: 'stray', message: 'Invalid sign-in response.' }
      }
      const value = url.searchParams.get('code')
      if (!value || url.searchParams.has('error')) {
        return { kind: 'reject', error: new Error(failed), message: failed }
      }
      return { kind: 'accept', value }
    }
  })
  const token = await exchangeDevinCode(code, codeVerifier, redirect)
  const saved = await stageCredentialFile(
    join(dataHome, 'devin', 'credentials.toml'),
    stringify({ windsurf_api_key: token }),
    { createDirectory: true, durable: true, requirePrivateWindowsFile: true }
  )
  if (!saved) {
    throw new Error('Could not protect Devin credentials.')
  }
}

async function exchangeDevinCode(code: string, verifier: string, redirect: string) {
  try {
    const response = await fetch(
      'https://server.codeium.com/exa.seat_management_pb.SeatManagementService/ExchangeDevinCLIPKCECode',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirect })
      }
    )
    if (!response.ok || response.redirected) {
      await response.body?.cancel()
      throw new Error(failed)
    }
    const result = await readFetchResponseJsonWithinLimit<unknown>(response, 64 * 1024)
    const token = isRecord(result) && (result.sessionToken ?? result.session_token)
    if (typeof token === 'string' && /^devin-session-token\$[^\s\p{C}]+$/u.test(token)) {
      return token
    }
  } catch {
    // Neither the authorization code nor an error body may appear in terminal output.
  }
  throw new Error(failed)
}
