import type { FilesystemApi } from '../../../shared/desktop-api/api/filesystem/filesystem-api'
import type {
  LocalLogTailChangedPayload,
  LocalLogTailReadArgs,
  LocalLogTailReadResult,
  LocalLogTailWatchArgs
} from '../../../shared/file-content/local-log-tail-types'
import { invokeNative, isTauriNativeHost, listenNative } from './tauri-native-host'

/** Native local log snapshot tailing used by the editor's live log tabs. */
export function createTauriNativeLocalLogTailApi(
  fallbackReadFile?: FilesystemApi['fs']['readFile']
): Partial<FilesystemApi['fs']> {
  if (!isTauriNativeHost()) {
    return {}
  }
  const api: Partial<FilesystemApi['fs']> = {
    readLocalLogTail: (args: LocalLogTailReadArgs): Promise<LocalLogTailReadResult> =>
      invokeNative('mio_read_local_log_tail', { args }),
    startLocalLogTail: (args: LocalLogTailWatchArgs): Promise<void> =>
      invokeNative('mio_start_local_log_tail', { args }),
    stopLocalLogTail: ({ subscriptionId }: { subscriptionId: string }): Promise<void> =>
      invokeNative('mio_stop_local_log_tail', { subscriptionId }),
    onLocalLogTailChanged: (
      callback: (payload: LocalLogTailChangedPayload) => void
    ): (() => void) => listenNative('fs:localLogTailChanged', callback)
  }
  if (fallbackReadFile) {
    api.readFile = async ({ filePath, includeLocalLogMetadata, connectionId, ...args }) => {
      if (!includeLocalLogMetadata || connectionId !== undefined) {
        return fallbackReadFile({ filePath, includeLocalLogMetadata, connectionId, ...args })
      }
      const snapshot = await invokeNative<Awaited<ReturnType<typeof fallbackReadFile>>>(
        'mio_read_local_log_snapshot',
        { path: filePath }
      )
      if (snapshot.contentByteLength !== undefined || snapshot.isBinary) {
        return snapshot
      }
      // Earlier hosts included an incomplete trailing record without its original byte offset.
      const content = snapshot.content.slice(0, snapshot.content.lastIndexOf('\n') + 1)
      return {
        ...snapshot,
        content,
        contentByteLength: new TextEncoder().encode(content).byteLength
      }
    }
  }
  return api
}
