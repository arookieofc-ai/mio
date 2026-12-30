import { describe, expect, it } from 'vitest'
import { getPreparedQuickOpenFiles, rankQuickOpenFiles } from './quick-open-path-search'

function rankedPaths(query: string, paths: readonly string[]): string[] {
  return rankQuickOpenFiles(query, getPreparedQuickOpenFiles(paths)).map((result) => result.path)
}

describe('quick-open filename prefix ranking', () => {
  it('ranks exact filename stems above filenames that only contain the query', () => {
    const paths = [
      'packages/backend/tests/integration/health/test_repository.py',
      'packages/search/src/search_app/chunks/repository.py',
      'packages/backend/src/app_backend/health/repository.py',
      'packages/search/tests/integration/chunks/test_repository.py'
    ]

    expect(rankedPaths('repository', paths).slice(0, 2).sort()).toEqual([
      'packages/backend/src/app_backend/health/repository.py',
      'packages/search/src/search_app/chunks/repository.py'
    ])
  })

  it('ranks filenames that start with the query above filenames that only contain it', () => {
    const paths = [
      'packages/backend/tests/integration/health/test_repository.py',
      'packages/search/src/search_app/chunks/repository.py'
    ]

    expect(rankedPaths('repo', paths)).toEqual([
      'packages/search/src/search_app/chunks/repository.py',
      'packages/backend/tests/integration/health/test_repository.py'
    ])
  })

  it('ranks an exact filename at least as high as its query.ext sibling', () => {
    const cases = [
      ['index.ts', 'src/index.ts.map', 'src/index.ts'],
      ['package.json', 'package.json.bak', 'package.json'],
      ['foo.test.ts', 'src/foo.test.ts.snap', 'src/foo.test.ts'],
      ['.env.local', '.env.local.example', '.env.local']
    ] as const
    for (const [query, sibling, exact] of cases) {
      expect(rankedPaths(query, [sibling, exact]), query).toEqual([exact, sibling])
    }
  })

  it('ranks a separator-equivalent exact stem above a longer literal prefix', () => {
    const cases = [
      ['my-file', 'modules/configuration/my-file-extra.ts', 'src/my_file.ts'],
      ['my_file', 'modules/configuration/my_file_extra.ts', 'src/my-file.ts']
    ] as const
    for (const [query, literalPrefix, equivalentStem] of cases) {
      expect(rankedPaths(query, [literalPrefix, equivalentStem]), query).toEqual([
        equivalentStem,
        literalPrefix
      ])
    }
  })

  it('matches a dotfile name after its leading dot', () => {
    expect(rankedPaths('env', ['envoy.yaml', 'src/environment.ts', '.env'])[0]).toBe('.env')
    expect(rankedPaths('gitignore', ['src/git/gitignore-parser.ts', '.gitignore'])).toEqual([
      '.gitignore',
      'src/git/gitignore-parser.ts'
    ])
  })

  it('does not skip a leading separator in a separator-equivalent filename', () => {
    expect(rankedPaths('my-file', ['src/_my_file.ts', 'src/my_file.ts'])).toEqual([
      'src/my_file.ts',
      'src/_my_file.ts'
    ])
  })

  it('ranks literal separators above substitutes for a separator-only query', () => {
    expect(rankedPaths('_', ['a/foo-bar.ts', 'a/foo_bar.ts'])).toEqual([
      'a/foo_bar.ts',
      'a/foo-bar.ts'
    ])
    expect(rankedPaths('__', ['b/foo--bar.ts', 'c/foo__bar.ts'])).toEqual([
      'c/foo__bar.ts',
      'b/foo--bar.ts'
    ])
  })

  it('puts an exact path with spaces before a more recent fuzzy match', () => {
    expect(
      rankedPaths('src/my file/readme.md', ['src/my-file/readme.md', 'src/my file/readme.md'])
    ).toEqual(['src/my file/readme.md', 'src/my-file/readme.md'])
  })
})
