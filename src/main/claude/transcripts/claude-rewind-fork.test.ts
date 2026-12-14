import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { claudeRecord } from '../../native-chat/agent-session-wire/recovery/testing/structured-agent-session-restart-resume.test-fixture'
import { ClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-router'
import {
  claudeLastLaunchedHome,
  claudeLaunchResumesTranscript
} from '../structured/launch/claude-structured-launch-home'
import { claudeRewindForkHomes } from './claude-rewind-fork'

const SOURCE = '11111111-1111-4111-8111-111111111111'
const BUCKET = '-Users-someone-project'
let root = ''

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('writes and searches a rewind fork where the chat last launched, not where it started', async () => {
  root = await mkdtemp(join(tmpdir(), 'mio-claude-rewind-'))
  const startHome = join(root, 'claude-profiles', 'account', 'home')
  const launchedHome = join(root, 'system-claude')
  const movedHome = join(root, '.claude')
  await mkdir(join(launchedHome, 'projects', BUCKET), { recursive: true })
  await writeFile(
    join(launchedHome, 'projects', BUCKET, `${SOURCE}.jsonl`),
    `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: SOURCE })}\n`
  )
  // Started under a managed account, then launched under the system default it routes to now.
  const record = claudeRecord('a1', SOURCE)
  record.accountHome = { variable: 'CLAUDE_CONFIG_DIR', path: startHome }
  record.launchedAccount = {
    fence: 2,
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: launchedHome }
  }
  const router = new ClaudeProfileRouter({
    dataRoot: root,
    userHome: root,
    env: {},
    getSettings: () => ({
      claudeManagedAccounts: [],
      activeClaudeManagedAccountId: null,
      activeClaudeManagedAccountIdsByRuntime: undefined,
      agentStatusHooksEnabled: false,
      disabledTuiAgents: []
    })
  })

  expect(claudeRewindForkHomes(record, router)).toEqual({
    destination: launchedHome,
    search: [launchedHome, startHome, movedHome]
  })

  // A later launch elsewhere still refuses the chat instead of resuming without its history.
  await expect(
    claudeLaunchResumesTranscript({
      router,
      leafUuid: 'a1',
      providerSessionId: SOURCE,
      claudeConfigDir: movedHome,
      recordHome: startHome,
      launchedHome: claudeLastLaunchedHome(record)
    })
  ).rejects.toMatchObject({ reason: 'historyInOtherAccount' })
  await expect(
    claudeLaunchResumesTranscript({
      router,
      leafUuid: 'a1',
      providerSessionId: SOURCE,
      claudeConfigDir: movedHome,
      recordHome: startHome
    })
  ).resolves.toBe(true)
})
