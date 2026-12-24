import {
  createNativeChatLocationHref,
  routeNativeChatHref
} from '../../../../../src/shared/native-chat/file-access/native-chat-href-routing'
import { splitFilePathLineSuffix } from './markdown-file-path-detection'
import { formatFileLinkLocation } from '../../../../../src/shared/file-links/file-link-location'

export type MarkdownHrefRoute =
  | { kind: 'web'; url: string }
  | { kind: 'file'; pathText: string }
  | { kind: 'none' }

export function routeMarkdownHref(href: string): MarkdownHrefRoute {
  const route = routeNativeChatHref(href)
  if (route.kind !== 'file') {
    return route
  }
  if (route.pathKind === 'literal') {
    return { kind: 'file', pathText: createNativeChatLocationHref(route) }
  }
  const pathText =
    route.line === null
      ? route.pathText
      : formatFileLinkLocation({
          ...route,
          pathText: splitFilePathLineSuffix(route.pathText).path
        })
  return { kind: 'file', pathText }
}
