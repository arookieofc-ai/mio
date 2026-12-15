import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { createContext, useCallback, useContext, useState, useMemo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import {
  nativeChatTextAttachmentPaths,
  chatTextAttachmentName,
  isCommittedChatAttachmentCandidate
} from '../../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import { NativeChatTextAttachmentPreview } from './NativeChatTextAttachmentPreview'
import { NativeChatMarkdownImageOwnerContext } from '../images/native-chat-markdown-image-owner'
import {
  isNativeChatStagedFileInScope,
  useIsNativeChatStagedFileInScope,
  useNativeChatStagedScopePaths
} from '../../drafts/native-chat-draft-attachment-staging'

export const NativeChatTextAttachmentOpener = createContext<
  ((path: string, text?: string) => void) | null
>(null)

export function NativeChatTextAttachmentScope({
  enabled,
  draftScopeKey,
  children
}: {
  enabled: boolean
  draftScopeKey?: string | null
  children: ReactNode
}) {
  return enabled ? (
    <StructuredAttachmentScope draftScopeKey={draftScopeKey}>{children}</StructuredAttachmentScope>
  ) : (
    <>{children}</>
  )
}

function StructuredAttachmentScope({
  draftScopeKey,
  children
}: {
  draftScopeKey?: string | null
  children: ReactNode
}) {
  const imageOwner = useContext(NativeChatMarkdownImageOwnerContext)
  const context = imageOwner?.runtimeContext ?? null
  const effectiveTarget = context?.target ?? null
  const visible = imageOwner?.isVisible ?? true
  const owner = JSON.stringify(context)
  const [selection, setSelection] = useState<{
    owner: string
    path: string
    text?: string
    stagedScope?: string
  } | null>(null)
  const selectedStagedAlive = useIsNativeChatStagedFileInScope(
    selection?.stagedScope,
    selection?.path ?? ''
  )
  const expired = Boolean(
    selection?.stagedScope && (selection.stagedScope !== draftScopeKey || !selectedStagedAlive)
  )
  // Only the preview retires when its chat hides, changes owner, or releases its staged file.
  if (selection && (selection.owner !== owner || !visible || expired)) {
    setSelection(null)
  }
  const selected = visible && !expired && selection?.owner === owner ? selection : null
  const open = useCallback(
    (path: string, text?: string) => {
      if (visible) {
        if (text !== undefined) {
          setSelection({ owner, path, text })
        } else if (draftScopeKey && isNativeChatStagedFileInScope(draftScopeKey, path)) {
          setSelection({ owner, path, stagedScope: draftScopeKey })
        } else {
          setSelection({ owner, path })
        }
      }
    },
    [draftScopeKey, owner, visible]
  )
  return (
    <NativeChatTextAttachmentOpener.Provider value={open}>
      {children}
      {selected ? (
        <NativeChatTextAttachmentPreview
          key={JSON.stringify([selected.path, selected.stagedScope ?? null, context])}
          path={selected.path}
          text={selected.text}
          stagedScope={selected.stagedScope}
          target={effectiveTarget}
          onClose={() => setSelection(null)}
        />
      ) : null}
    </NativeChatTextAttachmentOpener.Provider>
  )
}

function AttachmentButton({
  path,
  runtimeContext,
  stagedScope
}: {
  path: string
  runtimeContext?: RuntimeFileOperationArgs | null
  stagedScope?: string | null
}) {
  const t = useTranslate()
  useUiLanguageRevision()
  const [open, setOpen] = useState(false)
  const opener = useContext(NativeChatTextAttachmentOpener)
  const visible = useContext(NativeChatMarkdownImageOwnerContext)?.isVisible ?? true
  const effectiveTarget = runtimeContext?.target ?? null
  const stagedInScope = useIsNativeChatStagedFileInScope(stagedScope, path)
  const staged = Boolean(stagedScope && stagedInScope)
  if (open && !visible) {
    setOpen(false)
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          if (!visible) {
            return
          }
          if (opener && !staged) {
            opener(path)
          } else {
            setOpen(true)
          }
        }}
      >
        {chatTextAttachmentName(
          path,
          t('components.native-chat.composer.pastedTextLabel', 'Pasted text')
        )}
      </Button>
      {open && visible ? (
        <NativeChatTextAttachmentPreview
          path={path}
          stagedScope={staged ? (stagedScope ?? undefined) : undefined}
          target={effectiveTarget}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

export function NativeChatTextAttachments({
  content,
  structured,
  runtimeContext,
  stagedScope,
  renderText
}: {
  content: string
  structured: boolean
  runtimeContext?: RuntimeFileOperationArgs | null
  stagedScope?: string | null
  renderText: (text: string) => ReactNode
}) {
  const stagedPaths = useNativeChatStagedScopePaths(stagedScope)
  const paths = useMemo(
    () =>
      structured
        ? nativeChatTextAttachmentPaths(
            content,
            stagedScope
              ? (path) => isCommittedChatAttachmentCandidate(path) || stagedPaths.has(path)
              : undefined
          )
        : [],
    [content, stagedPaths, stagedScope, structured]
  )
  return (
    <>
      {renderText(content)}
      {paths.map((path) => (
        <AttachmentButton
          key={JSON.stringify([path, runtimeContext])}
          path={path}
          runtimeContext={runtimeContext}
          stagedScope={stagedScope}
        />
      ))}
    </>
  )
}
