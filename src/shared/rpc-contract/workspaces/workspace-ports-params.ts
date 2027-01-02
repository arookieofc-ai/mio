import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import {
  OptionalString,
  requiredNumber,
  requiredString,
  worktreeSelectorParams
} from '../rpc-param-primitives'

export const WorkspacePortScanParams = lazyZodObject(() => ({
  repoId: OptionalString
}))

export const WorkspacePortKillParams = lazyZodObject(() => ({
  repoId: OptionalString,
  pid: requiredNumber('Missing process id'),
  port: requiredNumber('Missing port')
}))

export const WorkspacePortProbePageParams = lazyZodObject(() => ({
  host: requiredString('Missing host'),
  port: requiredNumber('Missing port'),
  protocol: z.enum(['http', 'https'])
}))

export const WorkspacePortScanHostParams = worktreeSelectorParams()

export const WorkspacePortKillHostParams = lazyZodObject(() => ({
  worktree: requiredString('Missing worktree selector'),
  executionHostId: requiredString('Missing execution host'),
  pid: requiredNumber('Missing process id'),
  port: requiredNumber('Missing port')
}))

export const WorkspacePortRegisterLocalhostLabelParams = lazyZodObject(() => ({
  targetUrl: requiredString('Missing target URL'),
  projectName: requiredString('Missing project name'),
  worktreeName: requiredString('Missing worktree name'),
  worktreePath: requiredString('Missing worktree path'),
  repoId: requiredString('Missing repo id'),
  worktreeId: requiredString('Missing worktree id')
}))
