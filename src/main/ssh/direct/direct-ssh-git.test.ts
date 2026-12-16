import { expect, it, vi } from 'vitest'

let generation = 1
let connection = { getConnectGeneration: () => generation }
let branch = 'main'

vi.mock('./direct-ssh-workspace', () => ({
  directConnection: () => connection,
  directGit: async (_id: string, _root: string, args: readonly string[]) => {
    if (args[1] === 'checkout') {
      branch = args[2]!
      return ''
    }
    return `# branch.head ${branch}\n# branch.upstream origin/${branch}\n`
  }
}))

const { directGitProvider } = await import('./direct-ssh-git')

it('keeps a shared status snapshot separate from later writes and connections', async () => {
  const provider = directGitProvider('conn', '/repo')
  const other = directGitProvider('conn', '/repo')
  const initial = provider.getStatus('/repo')
  branch = 'external'
  const upstream = other.getUpstreamStatus('/repo')
  const checkout = other.checkoutBranch('/repo', 'feature')
  const changed = provider.getStatus('/repo')
  generation++
  branch = 'reconnected'
  const reconnected = provider.getStatus('/repo')
  connection = { getConnectGeneration: () => generation }
  branch = 'replacement'
  const replacement = provider.getStatus('/repo')
  await checkout
  branch = 'later'
  const later = provider.getStatus('/repo')

  expect((await initial).branch).toBe('refs/heads/main')
  expect((await upstream).upstreamName).toBe('origin/main')
  expect((await changed).branch).toBe('refs/heads/feature')
  expect((await reconnected).branch).toBe('refs/heads/reconnected')
  expect((await replacement).branch).toBe('refs/heads/replacement')
  expect((await later).branch).toBe('refs/heads/later')
})
