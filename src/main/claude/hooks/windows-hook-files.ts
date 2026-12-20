import { access, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AgentHookInstallStatus } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { getLockedExecutableAsidePath } from '../../agent-hooks/installation/scripts/locked-executable-rename'
import {
  restoreManagedScript,
  scriptStillExists
} from '../../agent-hooks/installation/scripts/managed-hook-script-refresh'
import {
  buildWindowsHookEnvironmentGuardLines,
  WINDOWS_HOOK_STDIN_DRAIN_COMMAND
} from '../../agent-hooks/installation/scripts/hook-stdin-contract'
import {
  resolveBundledWindowsNativeHookExecutable,
  WINDOWS_NATIVE_HOOK_EXECUTABLE_NAME
} from '../../agent-hooks/installation/commands/windows-native-hook-executable'
import { publishBundledWindowsNativeHookExecutable } from '../../agent-hooks/installation/scripts/windows-native-hook-publish'
import { WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD } from '../../agent-hooks/installation/scripts/claude-background-job-guard'

const PAYLOAD_FILE_NAME = 'claude-hook-impl.cmd'

export function getWindowsClaudeHookPayloadPath(entryPath: string): string {
  return join(dirname(entryPath), PAYLOAD_FILE_NAME)
}

export function getWindowsClaudeHookExecutablePath(entryPath: string): string {
  return join(dirname(entryPath), WINDOWS_NATIVE_HOOK_EXECUTABLE_NAME)
}

function fileExists(filePath: string): Promise<boolean> {
  return access(filePath).then(
    () => true,
    () => false
  )
}

/** Copy bytes unchanged to preserve Authenticode; return null to register the .cmd fallback. */
export async function installWindowsClaudeHookExecutable(
  entryPath: string
): Promise<string | null> {
  const destination = getWindowsClaudeHookExecutablePath(entryPath)
  try {
    await rm(getLockedExecutableAsidePath(destination), { force: true })
  } catch {
    // Leave a locked aside for a later install.
  }
  const source = resolveBundledWindowsNativeHookExecutable()
  try {
    if (source) {
      await restoreManagedScript(destination, await readFile(source), {
        moveLockedTargetAside: true
      })
      return destination
    }
  } catch {
    // Locked executable and aside files can block replacement.
  }
  // Existing executable builds all support the claude command.
  return (await fileExists(destination)) ? destination : null
}

export async function getWindowsClaudeHookFileStatus(
  status: AgentHookInstallStatus,
  entryPath: string,
  exeRegistered: boolean
): Promise<AgentHookInstallStatus> {
  if (status.state !== 'installed') {
    return status
  }
  const [entryExists, payloadExists, exeExists] = await Promise.all([
    fileExists(entryPath),
    fileExists(getWindowsClaudeHookPayloadPath(entryPath)),
    exeRegistered
      ? fileExists(getWindowsClaudeHookExecutablePath(entryPath))
      : Promise.resolve(true)
  ])
  if (!entryExists || !payloadExists || !exeExists) {
    return { ...status, state: 'partial', detail: 'Managed Claude hook script is missing' }
  }
  return status
}

export async function installWindowsClaudeHookFiles(
  entryPath: string,
  payload: string
): Promise<void> {
  await restoreManagedScript(getWindowsClaudeHookPayloadPath(entryPath), payload)
  await restoreManagedScript(entryPath, getWindowsClaudeHookEntry())
}

export function getWindowsClaudeHookEntry(): string {
  return [
    '@echo off',
    // Inherited delayed expansion would eat exclamation marks in the profile path.
    'setlocal DisableDelayedExpansion',
    `set "MIO_CLAUDE_HOOK_IMPL=%~dp0${PAYLOAD_FILE_NAME}"`,
    'if not exist "%MIO_CLAUDE_HOOK_IMPL%" goto :missing_impl',
    // Transfer control without CALL's second expansion of percent signs in the path.
    // A payload that exists but cannot start (locked, quarantined) falls through to the neutral reply.
    '"%MIO_CLAUDE_HOOK_IMPL%"',
    ':missing_impl',
    'echo {}',
    ...buildWindowsHookEnvironmentGuardLines(),
    WINDOWS_CLAUDE_BACKGROUND_JOB_GUARD,
    WINDOWS_HOOK_STDIN_DRAIN_COMMAND,
    'exit /b 0',
    ''
  ].join('\r\n')
}

export async function refreshWindowsClaudeHookFiles(
  entryPath: string,
  payload: string
): Promise<void> {
  await publishBundledWindowsNativeHookExecutable(getWindowsClaudeHookExecutablePath(entryPath), {
    createMissing: false
  })
  // Refresh only surviving entries; creating a missing entry requires installation.
  if (!(await scriptStillExists(entryPath))) {
    return
  }
  // Publish payload first so a failed migration preserves the old single-file hook.
  await restoreManagedScript(getWindowsClaudeHookPayloadPath(entryPath), payload)
  await restoreManagedScript(entryPath, getWindowsClaudeHookEntry())
}
