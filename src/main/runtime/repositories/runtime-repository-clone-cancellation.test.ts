import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { expect, it } from 'vitest'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import type { Repo } from '../../../shared/repository/repo-types'
import { RuntimeRepositoryCloneController } from './runtime-repository-clone-controller'
import { RepositoryCloneCancelled } from './repository-clone-operations'

function createCloneController(parent: string) {
  const repos: Repo[] = []
  const rawStore = {
    getRepos: () => repos,
    getRepo: (id: string) => repos.find((repo) => repo.id === id),
    addRepo: (repo: Repo) => repos.push(repo),
    getSettings: () => ({ workspaceDir: join(parent, 'workspaces'), nestWorkspaces: false })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only clone registration is persisted in this fixture.
  const store = rawStore as unknown as RuntimeStore
  const controller = new RuntimeRepositoryCloneController({
    getStore: () => store,
    invalidateResolvedWorktrees: () => {},
    invalidateWorktreeScan: () => {},
    notifyReposChanged: () => {}
  })
  return { controller, repos }
}

it('stops the owning device’s stalled Git clone before releasing its destination', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'mio-cancel-clone-'))
  const target = join(parent, 'incoming')
  const sibling = join(parent, 'existing')
  const { controller, repos } = createCloneController(parent)
  const { promise: started, resolve: start } = Promise.withResolvers<void>()
  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>()
  const server = createServer((_request, response) => {
    response.once('close', stop)
    start()
  })
  try {
    await mkdir(sibling)
    await writeFile(join(sibling, 'keep'), 'existing data')
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Expected a TCP test server')
    }
    const url = `http://127.0.0.1:${address.port}/repository.git`
    const attempt = controller.cloneForDevice('phone-a', 'clone-a', url, parent, 'incoming')
    const cloneOutcome = attempt.catch((error: unknown) => error)
    await Promise.race([
      started,
      cloneOutcome.then((outcome) => {
        throw outcome
      })
    ])
    await expect(controller.cancelForDeviceWithOutcome('phone-b', 'clone-a')).resolves.toBe(
      'finished'
    )
    expect((await readdir(parent)).filter((entry) => entry.startsWith('.mio-clone-'))).toHaveLength(
      1
    )

    await expect(controller.cancelForDeviceWithOutcome('phone-a', 'clone-a')).resolves.toBe(
      'cancelled'
    )
    expect(await cloneOutcome).toBeInstanceOf(RepositoryCloneCancelled)
    await stopped
    await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await readdir(parent)).filter((entry) => entry.startsWith('.mio-clone-'))).toEqual([])
    await expect(readFile(join(sibling, 'keep'), 'utf8')).resolves.toBe('existing data')
    expect(repos).toEqual([])

    const source = join(parent, 'source.git')
    await gitExecFileAsync(['init', '--bare', source], { cwd: parent, hostGit: true })
    const repo = await controller.cloneForDevice('phone-a', 'retry-a', source, parent, 'incoming')
    expect(normalize(repo.path)).toBe(normalize(target))
    expect(repos.map((registered) => registered.id)).toEqual([repo.id])
    await expect(controller.cancelForDeviceWithOutcome('phone-a', 'retry-a')).resolves.toBe(
      'finished'
    )
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(parent, { recursive: true, force: true })
  }
})
