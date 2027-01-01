import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

export const LinkPreviewGetParams = lazyZodObject(() => ({
  url: requiredString('Missing url')
}))
