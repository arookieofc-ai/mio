import { expect, it, vi } from 'vitest'
import { getPRFiles } from './pull-request-file-data'
import { getPRFileContents } from './pull-request-file-contents'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'

vi.mock('../../../git/command-runner/hosted-cli/gh-exec-file', () => ({
  ghExecFileAsync: vi.fn()
}))

const repository = { owner: 'acme', repo: 'project', host: 'github.com' }

function apiPath(args: string[]): string {
  return args.find((arg) => arg.startsWith('repos/')) ?? ''
}

function contentRef(args: string[]): string | null {
  return new URLSearchParams(apiPath(args).split('?')[1]).get('ref')
}

function fileContentsRequest(
  overrides: Partial<Parameters<typeof getPRFileContents>[0]> = {}
): Parameters<typeof getPRFileContents>[0] {
  return {
    repoPath: '/repo',
    prRepo: repository,
    prNumber: 7,
    path: 'a.ts',
    status: 'modified',
    headSha: 'c'.repeat(40),
    baseSha: 'b'.repeat(40),
    ...overrides
  }
}

it('returns the current changed files on refresh without guessing binaries', async () => {
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => ({
    stdout: JSON.stringify([
      {
        filename: args.includes('--cache') ? 'old.ts' : 'current.ts',
        status: 'added',
        additions: 1,
        deletions: 0,
        changes: 1
      }
    ]),
    stderr: ''
  }))

  await expect(getPRFiles('/repo', 7, repository)).resolves.toMatchObject([
    { path: 'old.ts', isBinary: false }
  ])
  await expect(
    getPRFiles('/repo', 7, repository, null, {}, { noCache: true })
  ).resolves.toMatchObject([{ path: 'current.ts', isBinary: false }])
})

it('diffs a pull request file from the merge base instead of the base branch tip', async () => {
  const mergeBase = 'a'.repeat(40)
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => {
    if (args.includes('--jq')) {
      return { stdout: `${mergeBase}\n`, stderr: '' }
    }
    return { stdout: `content at ${contentRef(args)}`, stderr: '' }
  })

  await expect(getPRFileContents(fileContentsRequest())).resolves.toMatchObject({
    original: `content at ${mergeBase}`,
    modified: `content at ${'c'.repeat(40)}`
  })
})

it('reports a failed merge base lookup and looks it up again on retry', async () => {
  const mergeBase = 'a'.repeat(40)
  let compareAttempts = 0
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => {
    if (args.includes('--jq')) {
      compareAttempts += 1
      if (compareAttempts === 1) {
        throw new Error('HTTP 502')
      }
      return { stdout: `${mergeBase}\n`, stderr: '' }
    }
    return { stdout: `content at ${contentRef(args)}`, stderr: '' }
  })
  const request = fileContentsRequest({ headSha: 'd'.repeat(40) })

  await expect(getPRFileContents(request)).rejects.toThrow('HTTP 502')
  await expect(getPRFileContents(request)).resolves.toMatchObject({
    original: `content at ${mergeBase}`
  })
  expect(compareAttempts).toBe(2)
})

it('detects a binary file when its contents are read', async () => {
  const mergeBase = '9'.repeat(40)
  const headSha = '8'.repeat(40)
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => {
    if (args.includes('--jq')) {
      return { stdout: `${mergeBase}\n`, stderr: '' }
    }
    return {
      stdout: contentRef(args) === headSha ? 'new\u0000bytes' : 'old text',
      stderr: ''
    }
  })

  await expect(
    getPRFileContents(fileContentsRequest({ baseSha: '7'.repeat(40), headSha }))
  ).resolves.toMatchObject({ originalIsBinary: false, modifiedIsBinary: true })
})

it('rejects an unreadable side of a rename and returns both revisions when retried', async () => {
  const headSha = '3'.repeat(40)
  const mergeBase = '2'.repeat(40)
  const request = fileContentsRequest({
    status: 'renamed' as const,
    path: 'new.txt',
    oldPath: 'old.txt',
    baseSha: '1'.repeat(40),
    headSha
  })
  let canReadParent = false
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => {
    if (args.includes('--jq')) {
      return { stdout: `${mergeBase}\n`, stderr: '' }
    }
    if (apiPath(args) === `repos/acme/project/contents/old.txt?ref=${mergeBase}`) {
      if (!canReadParent) {
        throw new Error('HTTP 403')
      }
      return { stdout: '', stderr: '' }
    }
    if (apiPath(args) === `repos/acme/project/contents/new.txt?ref=${headSha}`) {
      return { stdout: 'new content', stderr: '' }
    }
    return { stdout: '', stderr: '' }
  })

  await expect(getPRFileContents(request)).rejects.toThrow(/old\.txt.*HTTP 403/)
  canReadParent = true
  await expect(getPRFileContents(request)).resolves.toMatchObject({
    original: '',
    modified: 'new content',
    originalIsBinary: false,
    modifiedIsBinary: false
  })
})

it('reports a failed side only after the other side has settled', async () => {
  const failedHeads = ['e'.repeat(40), 'f'.repeat(40)]
  const mergeBase = '4'.repeat(40)
  const original = Promise.withResolvers<string>()
  const originalReadStarted = Promise.withResolvers<void>()
  vi.mocked(ghExecFileAsync).mockImplementation(async (args) => {
    if (args.includes('--jq')) {
      return { stdout: `${mergeBase}\n`, stderr: '' }
    }
    const ref = contentRef(args)
    if (ref && failedHeads.includes(ref)) {
      throw new Error('HTTP 502')
    }
    if (ref === mergeBase) {
      originalReadStarted.resolve()
      return { stdout: await original.promise, stderr: '' }
    }
    return { stdout: '', stderr: '' }
  })
  const settled = vi.fn()

  const contents = getPRFileContents(fileContentsRequest({ headSha: failedHeads[0] }))
  contents.catch(settled)
  await originalReadStarted.promise
  const added = fileContentsRequest({
    path: 'b.ts',
    status: 'added' as const,
    headSha: failedHeads[1]
  })
  await expect(getPRFileContents(added)).rejects.toThrow('HTTP 502')
  expect(settled).not.toHaveBeenCalled()

  original.resolve('original')
  await expect(contents).rejects.toThrow('HTTP 502')
})
