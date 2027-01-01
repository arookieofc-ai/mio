import { GitHubReadingTranslationParams } from '../../../../../../shared/rpc-contract/github/github-reading-translation-params'
import type { GitHubReadingTranslationHost } from '../../../../../text-generation/requests/github-reading-translation'
import { workspaceMethod } from '../../method-by-permission'
import type { RpcContext } from '../../../core'

function readingTranslationHost(runtime: RpcContext['runtime']): GitHubReadingTranslationHost {
  return {
    getSettings: () => runtime.requireStore().getSettings(),
    getAgentEnvironment: () => runtime.getCommitMessageAgentEnvironmentResolvers()
  }
}

export const GITHUB_READING_TRANSLATION_METHODS = [
  workspaceMethod('github.getReadingTranslationProvider', null, async (_params, { runtime }) => {
    const { getGitHubReadingTranslationProvider } =
      await import('../../../../../text-generation/requests/github-reading-translation')
    return getGitHubReadingTranslationProvider(readingTranslationHost(runtime))
  }),
  workspaceMethod(
    'github.translateReadingSegments',
    GitHubReadingTranslationParams,
    async (params, { runtime, signal }) => {
      const { translateGitHubReadingSegments } =
        await import('../../../../../text-generation/requests/github-reading-translation')
      return translateGitHubReadingSegments(readingTranslationHost(runtime), params, signal)
    }
  )
]
