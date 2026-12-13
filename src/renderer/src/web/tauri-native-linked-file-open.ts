import type {
  ShellOpenFileResult,
  ShellOpenLocalPathResult
} from '../../../shared/shell/opening/shell-open-types'
import {
  classifyLinkedFile,
  type LinkedFileAction
} from '../../../shared/shell/opening/linked-file-classification'
import { getBrowserPlatform } from './preload-api/web-storage'
import { invokeNative } from './tauri-native-host'

type NativeLinkedFileFacts = {
  names: string[]
  isFile: boolean
  isDirectory: boolean
  mode: number
  headBase64: string
  windowsPathExt?: string | null
}

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/** Fails closed: a path whose type cannot be inspected is revealed, never handed to the OS. */
async function classifyNativeLinkedFile(path: string): Promise<LinkedFileAction> {
  try {
    const facts = await invokeNative<NativeLinkedFileFacts>('mio_inspect_linked_file', { path })
    return classifyLinkedFile(
      {
        names: facts.names,
        isFile: facts.isFile,
        isDirectory: facts.isDirectory,
        mode: facts.mode,
        head: bytesFromBase64(facts.headBase64)
      },
      getBrowserPlatform(),
      facts.windowsPathExt ?? undefined
    )
  } catch {
    return 'reveal'
  }
}

/**
 * Open a linked file with the OS default app unless that would run it. Launchable binaries and
 * bundles are revealed; launchable text is revealed too, or with `textInEditor` left to the caller
 * to show in Mio.
 */
export async function openLinkedFileWithSystemDefault(
  path: string,
  textInEditor: boolean,
  openNativePath: (path: string) => Promise<boolean>,
  revealNativePath: (path: string) => Promise<ShellOpenLocalPathResult>
): Promise<ShellOpenFileResult> {
  const action = await classifyNativeLinkedFile(path)
  if (action === 'view-as-text' && textInEditor) {
    return 'open-in-editor'
  }
  if (action !== 'open') {
    return (await revealNativePath(path)).ok ? 'revealed' : 'failed'
  }
  return (await openNativePath(path)) ? 'opened' : 'failed'
}
