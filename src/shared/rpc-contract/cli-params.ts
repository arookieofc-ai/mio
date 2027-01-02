import { lazyZodObject } from '../schema/lazy-zod-schema'
import { OptionalString } from './rpc-param-primitives'

/** Optional WSL distro selector shared by local desktop and Tauri clients. */
export const CliWslInstall = lazyZodObject(() => ({
  distro: OptionalString.nullable()
}))
