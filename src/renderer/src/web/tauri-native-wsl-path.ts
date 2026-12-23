import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import { unwrapRuntimeRpcResult } from '../runtime/rpc/calls/runtime-rpc-result'

const checking = new Map<string, Promise<void>>()

async function checkWithLocalRuntime(path: string): Promise<void> {
  const [{ getTauriRuntimeEnvironmentId }, { callEnvironmentEnvelope }] = await Promise.all([
    import('./tauri-runtime-startup'),
    import('./runtime/client/web-runtime-calls')
  ])
  const local = getTauriRuntimeEnvironmentId()
  if (!local) {
    throw new Error('The local runtime is unavailable.')
  }
  unwrapRuntimeRpcResult(await callEnvironmentEnvelope(local, 'wslHosts.checkPath', { path }))
}

export function checkNativeWslPath(path: string): Promise<void> | undefined {
  // Match the Windows classifier, which excludes the system drive.
  const drive = /^([a-bd-z]):(?:[\\/]|$)/i.exec(path)?.[1]
  const distro = parseWslUncPath(path)?.distro
  if (!drive && !distro) {
    return
  }
  const key = drive ? `drive:${drive.toUpperCase()}` : `wsl:${distro}`
  let pending = checking.get(key)
  if (!pending) {
    pending = checkWithLocalRuntime(path).finally(() => checking.delete(key))
    checking.set(key, pending)
  }
  return pending
}
