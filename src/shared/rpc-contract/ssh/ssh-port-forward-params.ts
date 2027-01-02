import { z } from 'zod'
import { lazyZodExtender, lazyZodObject } from '../../schema/lazy-zod-schema'
import { SshTarget } from './ssh-target'

const extendSshTarget = lazyZodExtender(() => SshTarget)

export const SshAddPortForward = extendSshTarget(() => ({
  localPort: z.number().int().min(0).max(65_535),
  remoteHost: z.string().trim().min(1).max(512),
  remotePort: z.number().int().min(1).max(65_535),
  label: z.string().trim().max(200).optional()
}))

export const SshEnsurePortForward = extendSshTarget(() => ({
  remotePort: z.number().int().min(1).max(65_535)
}))

export const SshUpdatePortForward = extendSshTarget(() => ({
  id: z.string().min(1),
  localPort: z.number().int().min(0).max(65_535),
  remoteHost: z.string().trim().min(1).max(512),
  remotePort: z.number().int().min(1).max(65_535),
  label: z.string().trim().max(200).optional()
}))

export const SshRemovePortForward = lazyZodObject(() => ({
  id: z.string().min(1)
}))

export const SshListPortForwards = lazyZodObject(() => ({
  targetId: z.string().min(1).optional()
}))

export const SshRemoveSavedPortForward = extendSshTarget(() => ({
  localPort: z.number().int().min(0).max(65_535),
  remoteHost: z.string().trim().min(1).max(512),
  remotePort: z.number().int().min(1).max(65_535)
}))
