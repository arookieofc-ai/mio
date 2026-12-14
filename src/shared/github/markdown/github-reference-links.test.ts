import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'
import { githubReferenceRepo, linkGitHubReferences } from './github-reference-links'

describe('linkGitHubReferences', () => {
  function linkedParagraph(markdown: string): unknown {
    const tree = unified().use(remarkParse).parse(markdown)
    linkGitHubReferences(tree, { owner: 'acme', repo: 'widgets' })
    return tree.children[0]
  }

  it('keeps the author target of a reference-style link', () => {
    expect(linkedParagraph('[#123]\n\n[#123]: https://example.com/target')).toMatchObject({
      type: 'paragraph',
      children: [
        {
          type: 'linkReference',
          identifier: '#123',
          children: [{ type: 'text', value: '#123' }]
        }
      ]
    })
  })
})

describe('githubReferenceRepo', () => {
  const upstream = { owner: 'stablyai', repo: 'orca' }

  it('prefers origin by default even when an upstream fork parent is known', () => {
    expect(githubReferenceRepo({ upstream }, 'arookieofc/mio')).toEqual({
      owner: 'arookieofc',
      repo: 'mio'
    })
    expect(
      githubReferenceRepo({ upstream, issueSourcePreference: 'auto' }, 'arookieofc/mio')
    ).toEqual({
      owner: 'arookieofc',
      repo: 'mio'
    })
    expect(
      githubReferenceRepo({ upstream, issueSourcePreference: 'origin' }, 'arookieofc/mio')
    ).toEqual({
      owner: 'arookieofc',
      repo: 'mio'
    })
  })

  it('uses upstream only when issueSourcePreference explicitly selects upstream', () => {
    expect(
      githubReferenceRepo({ upstream, issueSourcePreference: 'upstream' }, 'arookieofc/mio')
    ).toEqual({
      owner: 'stablyai',
      repo: 'orca'
    })
  })

  it('falls back to origin when upstream preference is set without an upstream repo', () => {
    expect(githubReferenceRepo({ issueSourcePreference: 'upstream' }, 'arookieofc/mio')).toEqual({
      owner: 'arookieofc',
      repo: 'mio'
    })
  })

  it('returns null for non-github.com hosts', () => {
    expect(
      githubReferenceRepo({ upstream, issueSourcePreference: 'upstream' }, 'ghe.corp/team/app')
    ).toBeNull()
  })
})
