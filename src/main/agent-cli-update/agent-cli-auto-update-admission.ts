import { constants } from 'node:fs'
import { access, lstat, readFile, readlink, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { isTuiAgentEnabled } from '../../shared/agent-launch/catalog/tui-agent-selection'
import { hasExplicitTuiLaunchCommand } from '../../shared/agent-launch/startup/tui-agent-launch-command-override'
import { compareAppVersions } from '../../shared/app-lifecycle/identity/app-version'
import { supportsAgentCliAutoUpdate } from '../runtime/host-runtime-capabilities'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  hasNativeExecutableMagic,
  NATIVE_EXECUTABLE_HEAD_BYTES,
  readFileHead
} from '../../shared/shell/launch/cli-runtime-pairing-inputs'
import { resolveAgentCliUpdateMode } from '../../shared/updater/agent-cli-update-mode'
import { stripByteOrderMark } from '../../shared/text/byte-order-mark'
import { resolveClaudeGlobalConfigFile } from '../claude/configuration/claude-folder-trust-file'
import { claudeManagedSettingsFile } from '../claude/configuration/claude-managed-settings-file'
import type { AgentCliLookupResult } from './agent-cli-cached-lookup'
import type { AgentCliUpdateSettings, OwnAgentCli } from './agent-cli-own-install'

type Candidate = {
  remote?: boolean
  agent: string
  installedVersion: string
  release: AgentCliLookupResult<string>
  cli: Pick<OwnAgentCli, 'program' | 'realPath' | 'env'>
  userEnv: NodeJS.ProcessEnv
  settings: AgentCliUpdateSettings
}

function disablesUpdates(env: NodeJS.ProcessEnv, includesStartupDefaults = false): boolean {
  return [
    includesStartupDefaults && env.DISABLE_AUTOUPDATER === '1'
      ? undefined
      : env.DISABLE_AUTOUPDATER,
    env.DISABLE_UPDATES,
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC
  ].some((value) => value && !/^(0|false)$/i.test(value))
}

const policySchema = lazyZodSchema(() =>
  z.object({
    env: z.record(z.string(), z.string()).optional(),
    minimumVersion: z.string().optional(),
    autoUpdates: z.boolean().optional()
  })
)

async function permitsUpdates(file: string): Promise<boolean> {
  try {
    const policy = policySchema.parse(JSON.parse(stripByteOrderMark(await readFile(file, 'utf8'))))
    return (
      !policy.minimumVersion && policy.autoUpdates !== false && !disablesUpdates(policy.env ?? {})
    )
  } catch (error) {
    return isDefinitiveAbsence(error)
  }
}

async function absent(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return false
  } catch (error) {
    return isDefinitiveAbsence(error)
  }
}

async function resolveClaudeGlobalConfigFileAsync(args: {
  env: NodeJS.ProcessEnv
  homeDir: string
  style: 'posix' | 'win32'
}): Promise<string> {
  const legacyDir = args.env.CLAUDE_CONFIG_DIR ?? join(args.homeDir, '.claude')
  const legacyFile = join(legacyDir, '.config.json')
  const legacyExists = await access(legacyFile).then(
    () => true,
    () => false
  )
  return resolveClaudeGlobalConfigFile({
    env: args.env,
    homeDir: args.homeDir,
    style: args.style,
    exists: () => legacyExists
  })
}

/** Unknown or unwritable install directories refuse automatic updates conservatively. */
async function isWritableDir(dir: string): Promise<boolean> {
  try {
    await access(dir, constants.W_OK)
    const stat = await lstat(dir)
    return stat.isDirectory()
  } catch {
    return false
  }
}

export async function isAgentCliAutoUpdateEligible(candidate: Candidate): Promise<boolean> {
  const { release, installedVersion } = candidate
  return (
    release.fresh &&
    !!release.value &&
    /^\d+\.\d+\.\d+$/.test(release.value) &&
    compareAppVersions(release.value, installedVersion) > 0 &&
    isAgentCliAutoUpdateInstallEligible(candidate)
  )
}

export async function isAgentCliAutoUpdateInstallEligible({
  remote,
  agent,
  installedVersion,
  cli,
  settings,
  userEnv
}: Omit<Candidate, 'release'>): Promise<boolean> {
  if (
    agent !== 'claude' ||
    !supportsAgentCliAutoUpdate() ||
    (!remote && resolveAgentCliUpdateMode(settings) === 'off') ||
    !isTuiAgentEnabled(agent, settings.disabledTuiAgents) ||
    hasExplicitTuiLaunchCommand(settings, agent) ||
    !/^\d+\.\d+\.\d+$/.test(installedVersion)
  ) {
    return false
  }

  const home = homedir()
  const { program, realPath, env } = cli
  if (
    program !== join(home, '.local/bin/claude') ||
    realPath !== join(home, '.local/share/claude/versions', installedVersion) ||
    env.HOME !== home ||
    env.CLAUDE_CONFIG_DIR ||
    disablesUpdates(userEnv) ||
    disablesUpdates(settings.agentDefaultEnv?.claude ?? {}) ||
    disablesUpdates(env, true)
  ) {
    return false
  }
  try {
    if (
      (await realpath(dirname(program))) !== dirname(program) ||
      resolve(dirname(program), await readlink(program)) !== realPath ||
      (await realpath(program)) !== realPath
    ) {
      return false
    }
    const file = await lstat(realPath)
    if (
      !file.isFile() ||
      file.uid !== process.getuid?.() ||
      !(file.mode & 0o100) ||
      file.mode & 0o6022
    ) {
      return false
    }
    const head = await readFileHead(realPath, NATIVE_EXECUTABLE_HEAD_BYTES)
    if (
      !hasNativeExecutableMagic(head) ||
      (process.platform === 'linux' ? head[0] !== 0x7f : ![0xcf, 0xca].includes(head[0]))
    ) {
      return false
    }
    if (!(await isWritableDir(dirname(program))) || !(await isWritableDir(dirname(realPath)))) {
      return false
    }
    const managed = claudeManagedSettingsFile()
    return (
      (await absent(managed)) &&
      (await absent(join(dirname(managed), 'managed-settings.d'))) &&
      (await permitsUpdates(join(home, '.claude/settings.json'))) &&
      (await permitsUpdates(join(home, '.claude/settings.local.json'))) &&
      (await permitsUpdates(
        await resolveClaudeGlobalConfigFileAsync({ env, homeDir: home, style: 'posix' })
      ))
    )
  } catch {
    return false
  }
}
