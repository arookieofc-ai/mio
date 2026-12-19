import { dirname, join } from 'node:path'
import { resolveAppImageGenerationOfExecutable } from '../../../shared/desktop-distribution/appimage/appimage-cache-identity'
import {
  isAppImageStableLauncherReady,
  resolveAppImageStableLauncherPath
} from './appimage-stable-launcher'

// Generation services lack $APPIMAGE; register the stable launcher so later pruning cannot break it.
export async function resolveGenerationStableLauncherPath(
  resourcesPath: string
): Promise<string | null> {
  const generation = resolveAppImageGenerationOfExecutable(join(dirname(resourcesPath), 'mio'))
  if (!generation || !(await isAppImageStableLauncherReady(generation.cacheRootPath))) {
    return null
  }
  return resolveAppImageStableLauncherPath(generation.cacheRootPath)
}
