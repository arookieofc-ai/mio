import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLAUDE_PROFILE_POINTER_ENV } from '../../../../shared/agent-accounts/claude/claude-profile-routing'
import { MIOD_WSL_HOST_ENV } from '../../../../shared/remote-runtime/serve-supervisor/miod-server-launch-env'
import { ClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-router'
import {
  getClaudeProfileRouter,
  installClaudeProfileRouter
} from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import {
  checkClaudeTarget,
  followsDesktopClaudeSelection,
  prepareClaudeLaunchAccount,
  withClaudeLaunchAccountPin
} from './claude-launch-account'
import { claudeLaunchResumesTranscript } from './claude-structured-launch-home'

it('refuses a prepared Claude home after its login switches organizations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mio-claude-target-'))
  const previous = getClaudeProfileRouter()
  try {
    const home = join(root, 'claude-profiles', 'work', 'home')
    const email = 'person@example.test'
    const router = new ClaudeProfileRouter({
      dataRoot: root,
      userHome: root,
      env: {},
      getSettings: () => ({
        claudeManagedAccounts: [
          {
            id: 'work',
            email,
            organizationUuid: 'org-a',
            managedAuthPath: home,
            authMethod: 'subscription-oauth',
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ],
        activeClaudeManagedAccountId: null,
        agentStatusHooksEnabled: false,
        disabledTuiAgents: []
      })
    })
    installClaudeProfileRouter(router)
    await mkdir(home, { recursive: true })
    const login = (organizationUuid: string) =>
      writeFile(
        join(home, '.claude.json'),
        JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid } })
      )
    const verify = () =>
      checkClaudeTarget({ accountId: 'work', current: () => true }, router, {
        route: 'managed',
        accountId: 'work',
        home
      })
    await login('org-a')
    await expect(verify()).resolves.toBeUndefined()
    await login('org-b')
    await expect(verify()).rejects.toMatchObject({ reason: 'claudeAccountFolderMissing' })
  } finally {
    installClaudeProfileRouter(previous)
    await rm(root, { recursive: true, force: true })
  }
})

describe('Claude chat resume on a desktop-managed WSL host', () => {
  const savedHome = '/home/wsl/.local/share/mio/claude-profiles/previous/home'
  const managedHome = '/home/wsl/.local/share/mio/claude-profiles/selected/home'
  const systemHome = join(homedir(), '.claude')

  it('uses the desktop selection for both the probe and the restart', async () => {
    const managed = { CLAUDE_CONFIG_DIR: managedHome }
    expect((await prepareClaudeLaunchAccount(undefined, managed, savedHome, true)).home).toBe(
      managedHome
    )

    expect((await prepareClaudeLaunchAccount(undefined, {}, savedHome, true)).home).toBe(systemHome)
    expect(await withClaudeLaunchAccountPin(undefined, {}, savedHome, true)).toEqual({})
    expect((await prepareClaudeLaunchAccount(undefined, {}, savedHome)).home).toBe(savedHome)
  })

  it('keeps the saved account unless a WSL host received the desktop selection', async () => {
    const pointer = { [CLAUDE_PROFILE_POINTER_ENV]: '~/.mio/claude-profile' }
    const wslHost = { [MIOD_WSL_HOST_ENV]: '1', WSL_DISTRO_NAME: 'Ubuntu' }
    const launchHome = async (...gate: Parameters<typeof followsDesktopClaudeSelection>) =>
      (
        await prepareClaudeLaunchAccount(
          undefined,
          {},
          savedHome,
          await followsDesktopClaudeSelection(...gate)
        )
      ).home

    expect(await launchHome(pointer, wslHost, 'linux')).toBe(systemHome)
    expect(await launchHome(undefined, wslHost, 'linux')).toBe(savedHome)
    expect(await launchHome(pointer, { WSL_DISTRO_NAME: 'Ubuntu' }, 'linux')).toBe(savedHome)
    expect(await launchHome(pointer, wslHost, 'win32')).toBe(savedHome)
  })

  it.each(['last-message', null])(
    'resumes shared history and refuses history available only under the previous account (leaf %s)',
    async (leafUuid) => {
      const input = {
        router: undefined,
        leafUuid,
        providerSessionId: 'existing-chat',
        claudeConfigDir: systemHome,
        recordHome: savedHome,
        followDesktopSelection: true
      }
      await expect(
        claudeLaunchResumesTranscript({
          ...input,
          hasTranscript: async ({ claudeConfigDir }) => claudeConfigDir === systemHome
        })
      ).resolves.toBe(true)
      await expect(
        claudeLaunchResumesTranscript({
          ...input,
          hasTranscript: async ({ claudeConfigDir }) => claudeConfigDir === savedHome
        })
      ).rejects.toThrow('claude transcript is not in the selected account')
    }
  )
})
