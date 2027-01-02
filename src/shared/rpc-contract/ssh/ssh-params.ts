import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  MAX_SSH_RELAY_GRACE_PERIOD_SECONDS,
  MIN_SSH_RELAY_GRACE_PERIOD_SECONDS,
  SSH_REMOTE_RUNTIMES
} from '../../remote-runtime/ssh/ssh-types'
import { OptionalString, requiredString } from '../rpc-param-primitives'
import { SshTarget } from './ssh-target'
import { validSshFolderName } from '../../remote-runtime/ssh/ssh-folder-creation'
import { isWindowsAbsolutePathLike } from '../../file-access/cross-platform-path'

export { SshTarget }

const extendSshTarget = lazyZodExtender(() => SshTarget)

// Why `automatic`: a client's background connect must not lift the host's cancelled sign-in.
export const SshConnect = extendSshTarget(() => ({
  automatic: z.boolean().optional(),
  deployServer: z.boolean().optional()
}))

const boundedText = (max: number) => z.string().trim().min(1).max(max)

// Reject unknown keys, including credentials and host-owned fences, so callers cannot believe secrets were saved.
// Ask for credentials when connecting.
export const SshEditableTargetInput = lazyZodSchema(() =>
  z
    .object({
      label: boundedText(200),
      configHost: boundedText(512).optional(),
      host: boundedText(512),
      port: z.number().int().min(1).max(65_535),
      username: z.string().trim().max(200),
      identityFile: boundedText(4096).optional(),
      identityAgent: boundedText(4096).optional(),
      identitiesOnly: z.boolean().optional(),
      gssapiAuthentication: z.boolean().optional(),
      proxyCommand: boundedText(4096).optional(),
      jumpHost: boundedText(1024).optional(),
      relayGracePeriodSeconds: z
        .number()
        .int()
        .min(0)
        .max(MAX_SSH_RELAY_GRACE_PERIOD_SECONDS)
        .refine(
          (value) => value === 0 || value >= MIN_SSH_RELAY_GRACE_PERIOD_SECONDS,
          `Terminal timeout must be 0 or at least ${MIN_SSH_RELAY_GRACE_PERIOD_SECONDS} seconds`
        )
        .optional(),
      systemSshConnectionReuse: z.boolean().optional(),
      systemSshProxyConnectionReuse: z.boolean().optional(),
      reconnectOnLaunch: z.boolean().optional(),
      remoteRuntime: z.enum(SSH_REMOTE_RUNTIMES).optional(),
      agentMode: z.enum(['local', 'remote']).optional(),
      allowLocalShell: z.boolean().optional(),
      allowRemoteCliControl: z.boolean().optional()
    })
    .strict()
)

export const SshTargetAdd = lazyZodObject(() => ({ target: SshEditableTargetInput }))

/** Replaces the target's editable fields; an omitted optional field is cleared. */
export const SshTargetUpdate = extendSshTarget(() => ({ target: SshEditableTargetInput }))

// Why untrimmed: a remote folder name may legitimately end in a space.
export const SshBrowseDir = extendSshTarget(() => ({
  dirPath: z.string().min(1).max(4096)
}))

export const SshCreateDir = lazyZodSchema(() =>
  SshBrowseDir.extend({ name: z.string().min(1).max(255) }).refine(
    ({ dirPath, name }) =>
      (dirPath.startsWith('/') || isWindowsAbsolutePathLike(dirPath)) &&
      !dirPath.includes('\0') &&
      !/[\r\n]/.test(dirPath) &&
      validSshFolderName(name, dirPath)
  )
)

export const SshDownloadFolder = extendSshTarget(() => ({
  dirPath: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid remote directory path'),
  destinationPath: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid destination path')
}))

export const SshReadFileChunk = extendSshTarget(() => ({
  filePath: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid remote file path'),
  offset: z.number().int().min(0),
  length: z
    .number()
    .int()
    .min(1)
    .max(512 * 1024),
  expectedGeneration: z.number().int().nonnegative().optional()
}))

export const RepoAddRemote = lazyZodObject(() => ({
  connectionId: requiredString('Missing SSH target'),
  remotePath: requiredString('Missing remote path'),
  displayName: OptionalString,
  kind: z.enum(['git', 'folder']).optional()
}))

/** Explicit restore re-adopts tombstoned aliases; passive syncs preserve removals. */
export const SshConfigImport = lazyZodObject(() => ({
  reAdopt: z.boolean().optional()
}))

// Why optional filter/refresh: the picker's keystrokes reuse one cached parse; opening forces one.
export const SshConfigHostList = lazyZodObject(() => ({
  query: z.string().trim().max(512).optional(),
  refresh: z.boolean().optional()
}))

export const SshConfigHostResolve = lazyZodObject(() => ({
  alias: boundedText(512)
}))

/** `value: null` declines the prompt; the secret crosses only this authenticated channel, never events. */
export const SshCredentialSubmit = lazyZodObject(() => ({
  requestId: z.string().min(1).max(128),
  value: z.string().max(4096).nullable()
}))

export const SshLegacyRelayPane = lazyZodObject(() => ({
  ptyId: boundedText(4096)
}))

const extendSshLegacyRelayPane = lazyZodExtender(() => SshLegacyRelayPane)

export const SshLegacyRelayPaneDetach = extendSshLegacyRelayPane(() => ({
  // Why optional: clients older than viewer-scoped detach omit it; those viewers cannot be released safely.
  acquisitionId: z.number().int().optional()
}))

export const SshLegacyRelayPaneWrite = extendSshLegacyRelayPane(() => ({
  // Do not trim: terminal input may legitimately be whitespace.
  data: z.string().max(1_048_576)
}))

export const SshLegacyRelayPaneResize = extendSshLegacyRelayPane(() => ({
  cols: z.number().int().positive().max(10_000),
  rows: z.number().int().positive().max(10_000)
}))

export const SshLegacyRelayPaneOutputPaused = extendSshLegacyRelayPane(() => ({
  paused: z.boolean()
}))

export * from './ssh-port-forward-params'
