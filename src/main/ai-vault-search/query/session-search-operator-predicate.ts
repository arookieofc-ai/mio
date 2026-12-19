import type { AiVaultSearchQuerySplit } from '../../../shared/ai-vault/search/ai-vault-search-query-operators'
import { matchesAiVaultQueryOperators } from '../../../shared/ai-vault/session-display/ai-vault-session-filters'
import type { RetrievalScope } from './session-search-retrieval'

export function createSessionSearchOperatorPredicate(
  split: AiVaultSearchQuerySplit,
  candidateLimit: number
): RetrievalScope['matchesOperators'] {
  if (!split.repoTerms.length && !split.pathTerms.length) {
    return () => true
  }
  const matchesByFolder = split.pathTerms.length ? null : new Map<string | null, boolean>()
  return ({ cwd, file_path: filePath }) => {
    const known = matchesByFolder?.get(cwd)
    if (known !== undefined) {
      return known
    }
    const matches = matchesAiVaultQueryOperators({ cwd, filePath }, split)
    if (matchesByFolder && matchesByFolder.size < candidateLimit) {
      matchesByFolder.set(cwd, matches)
    }
    return matches
  }
}
