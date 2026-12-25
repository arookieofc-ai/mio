import { relative, sep } from 'node:path'
import { canonicalProjectPath } from './openidea-project-path'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import type {
  OpenIdeaRange,
  OpenIdeaSymbolSearchResult
} from '../../../shared/rpc-contract/editor/openidea-params'

type SymbolMatch = {
  name: string
  kind: string
  container: string | null
  path: string
  range: OpenIdeaRange
}
const RESULT_LIMIT = 100

export async function searchOpenIdeaSymbols(
  binary: string,
  owner: OpenIdeaProjectOwner,
  query: string
): Promise<OpenIdeaSymbolSearchResult> {
  const { root } = owner
  const { server, release } = await acquireOpenIdeaProject(binary, owner)
  try {
    // Read status first so a scan finishing during the query still gets one final refresh.
    const { indexing } = await server.invoke<{ indexing: boolean }>('index_status', {})
    const matches = await server.invoke<SymbolMatch[]>('find_symbols', {
      query,
      filter: 'all',
      limit: RESULT_LIMIT + 1
    })
    const paths = new Map<string, string>()
    await Promise.all(
      Array.from(new Set(matches.map((match) => match.path)), async (path) => {
        // Stale index entries and links leaving this workspace cannot become open-file targets.
        const file = await canonicalProjectPath(root, path).catch(() => null)
        if (file) {
          paths.set(path, relative(root, file).split(sep).join('/'))
        }
      })
    )
    const symbols: OpenIdeaSymbolSearchResult['symbols'] = []
    matches.forEach(({ name, kind, container, path, range }) => {
      const relativePath = paths.get(path)
      if (relativePath) {
        symbols.push({
          name,
          kind,
          container,
          relativePath,
          line: range.start.line + 1,
          column: range.start.col + 1
        })
      }
    })
    return {
      symbols: symbols.slice(0, RESULT_LIMIT),
      indexing,
      truncated: matches.length > RESULT_LIMIT
    }
  } finally {
    release()
  }
}
