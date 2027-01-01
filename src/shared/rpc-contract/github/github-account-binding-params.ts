import { z } from 'zod'
import { lazyZodExtender } from '../../schema/lazy-zod-schema'
import { RepoSelector } from './github-repo-target-params'
import { requiredString } from '../rpc-param-primitives'

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

export const BindableAccounts = extendRepoSelector(() => ({
  refreshCapability: z.boolean().optional()
}))

export const ValidateAccountBinding = extendRepoSelector(() => ({
  host: requiredString('Missing host'),
  user: requiredString('Missing user')
}))
