import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import { installRealWorkerThreadChildProcesses } from '../../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { getBlame } from '../blame/git-blame-read'
import { getDiff } from './file-diff'

installRealWorkerThreadChildProcesses()

let repo: string

const git = (args: string[]) => gitExecFileAsync(args, { cwd: repo })

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'mio-git-backslash-path-'))
  await git(['init', '-q'])
  await git(['config', 'core.autocrlf', 'false'])
})

afterEach(async () => {
  await removeTree(repo)
})

it.skipIf(process.platform === 'win32')(
  'reads the stored blob and textconv driver of a POSIX file name with a backslash',
  async () => {
    await git(['config', 'diff.upper.textconv', 'tr a-z A-Z <'])
    await writeFile(join(repo, '.gitattributes'), 'a* diff=upper\n')
    await writeFile(join(repo, 'a\\b.txt'), 'old line\n')
    await git(['add', '--', '.gitattributes', 'a\\b.txt'])
    await git([
      '-c',
      'user.name=Diff Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=.git/hooks',
      'commit',
      '-qm',
      'backslash'
    ])
    await writeFile(join(repo, 'a\\b.txt'), 'new line\n')
    await git(['add', '--', 'a\\b.txt'])

    expect(await getDiff(repo, 'a\\b.txt', true)).toMatchObject({
      kind: 'text',
      originalContent: 'OLD LINE\n',
      modifiedContent: 'NEW LINE\n'
    })
    expect(await getBlame(repo, 'a\\b.txt')).toMatchObject({
      kind: 'ready',
      headText: 'old line\n'
    })
  }
)

it.skipIf(process.platform === 'win32')(
  'diffs a POSIX file whose backslash name starts with a submodule path as a plain file',
  async () => {
    await writeFile(join(repo, 'sub\\notes.md'), 'old\n')
    await git(['add', '--', 'sub\\notes.md'])
    await git([
      '-c',
      'user.name=Diff Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=.git/hooks',
      'commit',
      '-qm',
      'notes'
    ])
    const head = (await git(['rev-parse', 'HEAD'])).stdout.trim()
    await git(['update-index', '--add', '--cacheinfo', `160000,${head},sub`])
    await writeFile(join(repo, '.gitmodules'), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n')
    await git(['add', '--', '.gitmodules'])
    await git([
      '-c',
      'user.name=Diff Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=.git/hooks',
      'commit',
      '-qm',
      'gitlink'
    ])
    await writeFile(join(repo, 'sub\\notes.md'), 'new\n')

    expect(await getDiff(repo, 'sub\\notes.md', false)).toMatchObject({
      kind: 'text',
      originalContent: 'old\n',
      modifiedContent: 'new\n'
    })
  }
)
