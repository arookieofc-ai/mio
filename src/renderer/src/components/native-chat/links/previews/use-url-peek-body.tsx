import { useContext, useMemo, type ReactNode } from 'react'
import { NativeChatGitHubPeekBody, resolveGitHubPeekLink } from './NativeChatGitHubLinkPeek'
import { NativeChatWebPeekBody } from './NativeChatWebLinkPeek'
import { NativeChatLinkPeekContext } from './native-chat-link-peek-context'
import { previewableWebUrl } from './native-chat-web-link-preview'
import { parseGitHubIssueOrPRLink } from '../../../../../../shared/github/repositories/links'

export function useUrlPeekBody(
  href: string | undefined,
  githubFallback?: ReactNode,
  githubFailedFallback?: ReactNode
): ReactNode {
  const { githubRepo, githubRoutingAuthorityKey, webPreviews } =
    useContext(NativeChatLinkPeekContext)
  return useMemo(() => {
    const webUrl = webPreviews ? previewableWebUrl(href) : null
    const webBody = webUrl ? (
      <NativeChatWebPeekBody
        key={webUrl}
        url={webUrl}
        runtimeEnvironmentId={webPreviews?.runtimeEnvironmentId ?? null}
      />
    ) : null
    const github = href ? resolveGitHubPeekLink(githubRepo, href) : null
    if (githubRepo && github) {
      return (
        <NativeChatGitHubPeekBody
          key={`repo:${githubRepo.repo.id}:${href}`}
          source={{ kind: 'repo', repo: githubRepo.repo }}
          link={github.link}
          otherRepoFallback={githubFallback ?? (github.ownRepo ? undefined : webBody)}
          failedFallback={githubFailedFallback}
        />
      )
    }
    // No chat repo on the link's host, as in a folder workspace: another repo on the chat's host
    // can still answer with its GitHub sign-in. A web page fetch can't read private repos.
    const routed = href && githubRoutingAuthorityKey ? parseGitHubIssueOrPRLink(href) : null
    if (routed && githubRoutingAuthorityKey) {
      return (
        <NativeChatGitHubPeekBody
          key={`routed:${githubRoutingAuthorityKey}:${href}`}
          source={{ kind: 'routed', authorityKey: githubRoutingAuthorityKey }}
          link={routed}
          otherRepoFallback={githubFallback ?? webBody}
          failedFallback={githubFailedFallback}
        />
      )
    }
    return webBody
  }, [
    githubFailedFallback,
    githubFallback,
    githubRepo,
    githubRoutingAuthorityKey,
    href,
    webPreviews
  ])
}
