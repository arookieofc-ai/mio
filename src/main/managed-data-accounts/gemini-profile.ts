import { lstat } from 'node:fs/promises'
import { readCredentialSourceFile } from '../credentials/credential-source-file'
import { join } from 'node:path'
import { z } from 'zod'
import { stageCredentialFile } from '../credentials/credential-file-io'

export function geminiCredentials(value: unknown): string | undefined {
  const parsed = z
    .object({
      access_token: z.string().trim().min(1).optional(),
      refresh_token: z.string().trim().min(1),
      expiry_date: z.number().nonnegative().default(0),
      token_type: z.literal('Bearer').optional(),
      scope: z.string().optional(),
      id_token: z.string().optional()
    })
    .safeParse(value)
  return parsed.success ? JSON.stringify(parsed.data) : undefined
}

export async function captureGeminiProfile(
  source: string,
  directory: string,
  expected?: string
): Promise<void> {
  const folder = join(source, '.gemini')
  if (!(await lstat(folder)).isDirectory()) {
    throw new Error('Invalid Gemini login directory.')
  }
  const raw = await readCredentialSourceFile(join(folder, 'oauth_creds.json'))
  let credentials: string | undefined
  let email: string | undefined
  try {
    credentials = geminiCredentials(JSON.parse(raw))
    const accounts = JSON.parse(
      await readCredentialSourceFile(join(folder, 'google_accounts.json'))
    )
    email = z.object({ active: z.email() }).safeParse(accounts).data?.active
  } catch {
    // Only a new login can be captured without a verified email.
  }
  if (!credentials) {
    throw new Error('Gemini CLI did not save an OAuth login.')
  }
  if (expected && email?.toLowerCase() !== expected.toLowerCase()) {
    throw new Error('Sign in with the original Gemini account.')
  }
  await saveGeminiProfile(directory, credentials, email)
}

export async function saveGeminiProfile(
  directory: string,
  credentials: string,
  email?: string
): Promise<void> {
  const options = { createDirectory: true, durable: true, requirePrivateWindowsFile: true }
  const folder = join(directory, '.gemini')
  const settings = JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } })
  const active = z.email().safeParse(email)
  if (
    !(await stageCredentialFile(join(folder, 'settings.json'), settings, options)) ||
    (active.success &&
      !(await stageCredentialFile(
        join(folder, 'google_accounts.json'),
        JSON.stringify({ active: active.data, old: [] }),
        options
      ))) ||
    !(await stageCredentialFile(join(folder, 'oauth_creds.json'), credentials, options))
  ) {
    throw new Error('Could not protect Gemini credentials.')
  }
}
