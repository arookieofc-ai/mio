import {
  Children,
  cloneElement,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react'
import type { Element } from 'hast'
import CommentMarkdown, {
  type CommentMarkdownExtension
} from '@/components/comment-markdown/CommentMarkdown'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { createDocumentCommentMarkdownComponents } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { cn } from '@/lib/class-names'
import { withoutPendingNativeChatVisualDirectiveTail } from '../../../../../shared/native-chat/visuals/native-chat-visual-directive'
import { NativeChatMarkdownCodeBlockContext } from './native-chat-markdown-code-block-context'
import { useNativeChatVisualMarkdownExtension } from '../media/visuals/native-chat-visual-markdown-extension'
import {
  useNativeChatFileLinkExists,
  useNativeChatFileLinkRootName,
  useNativeChatFileLinkWindowsHost
} from '../links/actions/use-native-chat-file-link-existence'
import { NativeChatMarkdownImageLinkContext } from '../media/images/NativeChatMarkdownImage'
import { NativeChatDeferredMarkdownImage } from '../media/images/NativeChatDeferredMarkdownImage'
import { remarkNativeChatFileDestinations } from './native-chat-markdown-file-destinations'
import { remarkNativeChatProse } from './native-chat-prose-parser'
import { remarkNativeChatListItemNumbers } from './native-chat-markdown-list-item-numbers'
import { NativeChatLinkPeek } from '../links/previews/NativeChatLinkPeek'
import {
  createNativeChatMentionExtension,
  NativeChatInvocationsContext,
  NativeChatMentionEveryoneContext,
  NativeChatMentionNamesContext,
  NativeChatSlackPeopleContext,
  withBoundBotMentions
} from '../native-chat-markdown-mentions'
import type { NativeChatInvocations } from './native-chat-invocation-tokens'
import type { SlackPeople } from '../../../../../shared/connectors/slack-message-markup'
import { NativeChatLinkPeekContext } from '../links/previews/native-chat-link-peek-context'
import { useNativeChatLinkClick } from '../links/actions/native-chat-link-click-context'
import './native-chat-markdown.css'

/** Existing words stay opaque when a reply first starts growing. */
function useWordFadeArmed(fading: boolean): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!fading) {
      setArmed(false)
      return
    }
    const frame = requestAnimationFrame(() => setArmed(true))
    return () => cancelAnimationFrame(frame)
  }, [fading])
  return armed && fading
}

type NativeChatMarkdownProps = Omit<
  ComponentProps<typeof CommentMarkdown>,
  | 'fileLinkExists'
  | 'fileLinkWindowsHost'
  | 'fileLinkRootName'
  | 'onLinkClick'
  | 'allowFileUriLinks'
  | 'singleTildeStrikethrough'
> & {
  /** Underline file paths in the text that exist in the chat's workspace, when the chat can open them. */
  linkifyFilePaths?: boolean
  visualMessageId?: string
  /** The text is still arriving: it renders block by block, so an append re-parses only its tail. */
  streaming?: boolean
  /** The transcript row's identity, so reader choices inside the text outlive the row's mount. */
  rowKey?: string
  /** The content is a Slack message's drawn form: its mention links draw as mentions. */
  slackMentions?: boolean
  /** Highlight a leading `/command` and known skill invocations in sent user messages. */
  chipInvocations?: boolean
  /** False keeps the fade's word elements (a held selection's) but animates nothing. */
  fadeAnimates?: boolean
}

const NO_NAMES: readonly string[] = []

/** Every chat surface rewrites `file:` destinations before sanitize can drop them. */
function withFileDestinations(
  visualExtension: CommentMarkdownExtension | undefined,
  mentionNames: readonly string[] | null,
  everyone = true,
  slackMentions = false,
  slackPeople: SlackPeople | null = null,
  invocations: NativeChatInvocations | null = null
): CommentMarkdownExtension {
  const names = mentionNames ?? (slackMentions || slackPeople || invocations ? NO_NAMES : null)
  const mentions = names
    ? createNativeChatMentionExtension(
        names,
        everyone && names.length > 0,
        slackMentions,
        slackPeople,
        invocations
      )
    : null
  return {
    remarkPlugins: [
      ...(visualExtension?.remarkPlugins ?? []),
      remarkNativeChatProse,
      remarkNativeChatFileDestinations,
      ...(mentions?.remarkPlugins ?? [])
    ],
    extraFlowSyntaxMarkers: visualExtension?.remarkPlugins.length
      ? visualExtension.extraFlowSyntaxMarkers
      : [],
    sanitizeAttributes: {
      ...visualExtension?.sanitizeAttributes,
      ...mentions?.sanitizeAttributes
    },
    components: { ...visualExtension?.components, ...mentions?.components }
  }
}

type MarkdownElementProps = { node?: { tagName: string }; children?: ReactNode }

function containsImage(children: ReactNode): boolean {
  return Children.toArray(children).some(
    (child) =>
      isValidElement<MarkdownElementProps>(child) &&
      (child.props.node?.tagName === 'img' || containsImage(child.props.children))
  )
}

const HEADING_SPACING =
  'mt-5 mb-2.5 font-semibold first:mt-0 [&+:is(div,pre,blockquote,hr,h1,h2,h3,h4,h5,h6)]:mt-2.5'

// Wait for a following block before spacing a bold line as a heading during streaming.
const PARAGRAPH_SPACING = 'my-2.5 first:mt-0 last:mb-0'
const BOLD_LINE_HEADING_SPACING = `${PARAGRAPH_SPACING} [:where(.native-chat-markdown)>&:where(:not(:first-child,:last-child,:is(h1,h2,h3,h4,h5,h6,[data-bold-line])+p))]:mt-5 [:where(.native-chat-markdown)>&+:is(div,pre,blockquote,hr,h1,h2,h3,h4,h5,h6)]:mt-2.5`

function isBoldOnlyParagraph(node: Element | undefined): boolean {
  const content = node?.children.filter(
    (child) => child.type !== 'text' || child.value.trim() !== ''
  )
  return content?.length === 1 && content[0].type === 'element' && content[0].tagName === 'strong'
}

function nativeChatHeading(
  Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6',
  className = HEADING_SPACING
): CommentMarkdownExtension['components']['h1'] {
  return ({ children }) => <Tag className={className}>{children}</Tag>
}

// The chat's own text blocks: list items take the paragraphs' line height (the shared comment
// renderer gives them leading-relaxed), 10px between blocks and 3px between items at 13px.
const NATIVE_CHAT_TEXT_BLOCK_COMPONENTS: CommentMarkdownExtension['components'] = {
  h1: nativeChatHeading('h1', `${HEADING_SPACING} leading-tight`),
  h2: nativeChatHeading('h2', `${HEADING_SPACING} leading-tight`),
  h3: nativeChatHeading('h3', `${HEADING_SPACING} leading-tight`),
  h4: nativeChatHeading('h4'),
  h5: nativeChatHeading('h5'),
  h6: nativeChatHeading('h6'),
  p: ({ node, children }) => {
    const boldLine = isBoldOnlyParagraph(node)
    return (
      <p
        className={boldLine ? BOLD_LINE_HEADING_SPACING : PARAGRAPH_SPACING}
        data-bold-line={boldLine ? '' : undefined}
      >
        {children}
      </p>
    )
  },
  ul: ({ children }) => <ul className="my-2.5 ml-5 list-disc space-y-0.75">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="my-2.5 ml-5 list-decimal space-y-0.75">
      {children}
    </ol>
  ),
  li: ({ children, value }) => (
    <li value={value} className="[&>input]:pointer-events-none">
      {children}
    </li>
  )
}

function createNativeChatImageExtension(
  visualExtension: CommentMarkdownExtension | undefined,
  onLinkClick: CommentMarkdownLinkClickHandler | undefined,
  mentionNames: readonly string[] | null,
  everyone: boolean,
  slackMentions: boolean,
  slackPeople: SlackPeople | null,
  invocations: NativeChatInvocations | null
): CommentMarkdownExtension {
  const Anchor = createDocumentCommentMarkdownComponents(onLinkClick).a
  const base = withFileDestinations(
    visualExtension,
    mentionNames,
    everyone,
    slackMentions,
    slackPeople,
    invocations
  )
  return {
    ...base,
    remarkPlugins: [...base.remarkPlugins, remarkNativeChatListItemNumbers],
    sanitizeAttributes: { ...base.sanitizeAttributes, li: ['value'] },
    components: {
      ...NATIVE_CHAT_TEXT_BLOCK_COMPONENTS,
      ...base.components,
      img: ({ src, alt }) => <NativeChatDeferredMarkdownImage src={src} alt={alt} />,
      a: (props) => {
        const renderAnchor = (children: ReactNode): ReactNode => (
          <NativeChatLinkPeek href={props.href}>
            {typeof Anchor === 'function' ? (
              <Anchor {...props}>{children}</Anchor>
            ) : (
              <a href={props.href}>{children}</a>
            )}
          </NativeChatLinkPeek>
        )
        const renderChild = (child: ReactNode): ReactNode => {
          if (!isValidElement<MarkdownElementProps>(child) || !containsImage(child)) {
            return renderAnchor(child)
          }
          if (child.props.node?.tagName === 'img') {
            return (
              <NativeChatMarkdownImageLinkContext.Provider value={props.href}>
                <span data-native-chat-link-href={props.href}>{child}</span>
              </NativeChatMarkdownImageLinkContext.Provider>
            )
          }
          return cloneElement(child, {}, Children.map(child.props.children, renderChild))
        }
        return containsImage(props.children)
          ? Children.map(props.children, renderChild)
          : renderAnchor(props.children)
      }
    }
  }
}

export function NativeChatMarkdown({
  className,
  linkifyFilePaths = false,
  fadeFrom,
  visualMessageId,
  streaming = false,
  growing = false,
  rowKey,
  content,
  variant,
  slackMentions = false,
  chipInvocations = false,
  fadeAnimates = true,
  ...props
}: NativeChatMarkdownProps): React.JSX.Element {
  const onLinkClick = useNativeChatLinkClick()
  const wordFadeArmed = useWordFadeArmed(fadeFrom !== undefined && fadeAnimates)
  const visualExtension = useNativeChatVisualMarkdownExtension(visualMessageId)
  const mentionNames = withBoundBotMentions(useContext(NativeChatMentionNamesContext), content)
  const everyone = useContext(NativeChatMentionEveryoneContext)
  // A Slack message's drawn form has its tokens drawn already.
  const chatSlackPeople = useContext(NativeChatSlackPeopleContext)
  const slackPeople = slackMentions ? null : chatSlackPeople
  const chatInvocations = useContext(NativeChatInvocationsContext)
  const invocations = chipInvocations ? chatInvocations : null
  const extension = useMemo(
    () =>
      variant === 'document'
        ? createNativeChatImageExtension(
            visualExtension,
            onLinkClick,
            mentionNames,
            everyone,
            slackMentions,
            slackPeople,
            invocations
          )
        : withFileDestinations(
            visualExtension,
            mentionNames,
            everyone,
            slackMentions,
            slackPeople,
            invocations
          ),
    [
      everyone,
      invocations,
      mentionNames,
      onLinkClick,
      slackMentions,
      slackPeople,
      variant,
      visualExtension
    ]
  )
  const fileLinkExists = useNativeChatFileLinkExists(
    linkifyFilePaths && onLinkClick !== undefined,
    streaming
  )
  const fileLinkWindowsHost = useNativeChatFileLinkWindowsHost()
  const fileLinkRootName = useNativeChatFileLinkRootName()
  const { githubRepo } = useContext(NativeChatLinkPeekContext)
  const contentGrowing = growing || streaming
  const codeBlockContext = useMemo(
    () => ({ rowKey, growing: contentGrowing }),
    [rowKey, contentGrowing]
  )
  return (
    <NativeChatMarkdownCodeBlockContext.Provider value={codeBlockContext}>
      <CommentMarkdown
        {...props}
        variant={variant}
        growing={contentGrowing}
        // Only the document variant's links can peek; bare #123 links follow it.
        githubRepo={variant === 'document' ? githubRepo?.referenceRepo : undefined}
        onLinkClick={onLinkClick}
        allowFileUriLinks={onLinkClick !== undefined}
        content={
          visualExtension && streaming
            ? withoutPendingNativeChatVisualDirectiveTail(content)
            : content
        }
        math
        extension={extension}
        fileLinkExists={fileLinkExists}
        fileLinkWindowsHost={fileLinkWindowsHost}
        fileLinkRootName={fileLinkRootName}
        fadeFrom={fadeFrom}
        renderMermaid={!streaming}
        keepMermaidSourceWhilePending
        unknownHtmlAsText
        singleTildeStrikethrough={false}
        data-word-fade={wordFadeArmed ? '' : undefined}
        data-block-fade={wordFadeArmed && streaming ? '' : undefined}
        className={cn('native-chat-markdown', className)}
      />
    </NativeChatMarkdownCodeBlockContext.Provider>
  )
}
