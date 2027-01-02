// A folder on a paired computer, as files.browseServerDir lists it there: `~` is that computer's home.
import * as z from 'zod'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const hostDirectoryRead = deferredRpc.requireResultOrThrowMessage({
  name: 'files.browse-server-dir',
  method: 'files.browseServerDir',
  read: rpcResultVariant(
    'host-directory',
    z.looseObject({
      resolvedPath: z.string(),
      // isGitRepo is only sent when asked for, and only by hosts that know it; absent means unknown.
      entries: z.array(
        z.looseObject({
          name: z.string(),
          isDirectory: z.boolean(),
          isGitRepo: z.boolean().optional()
        })
      ),
      pathFlavor: z.enum(['posix', 'win32']),
      isGitRepo: z.boolean().optional()
    })
  )
})

export type HostDirectory = ReturnType<typeof hostDirectoryRead.interpret>

export async function readHostDirectory(
  client: RpcClient,
  path: string,
  options: { markGitRepos?: boolean } = {}
): Promise<HostDirectory> {
  return hostDirectoryRead.interpret(
    await hostDirectoryRead.request(
      client,
      options.markGitRepos ? { path, markGitRepos: true } : { path }
    )
  )
}
