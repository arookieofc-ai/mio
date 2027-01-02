import {
  projectNativeChatPastedText,
  settleNativeChatPastedText
} from '../paste/native-chat-composer-pasted-text-references'
import {
  NATIVE_CHAT_PASTED_TEXT_TOKEN,
  nativeChatPastedTextLabel,
  nativeChatPastedTextOperations,
  nativeChatPastedTextToken
} from '../paste/native-chat-pasted-text-reference'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import {
  isBrowserAttachmentFileToken,
  readBrowserAttachmentFile
} from '@/lib/files/drop/browser-attachment-files'
import { basename } from '@/lib/path'
import type { Translate } from '@/i18n/use-translate'
import { readRuntimeFileBytes } from '@/runtime/files/reads/runtime-paged-file-read'
import type { NativeChatComposerDraft } from '../drafts/native-chat-composer-draft-storage'
import { stageNativeChatDraftFile } from '../drafts/native-chat-draft-attachment-staging'
import { AGENT_SESSION_ATTACHMENT_MAX_BYTES } from '../../../../../shared/agent-session/agent-session-attachments'
import {
  isNativeChatPastedImagePath,
  isNativeChatPastedTextPath
} from '../../../../../shared/native-chat/attachments/native-chat-image-label'
import { replaceImageReferences } from '../../../../../shared/native-chat/attachments/native-chat-image-reference'
import {
  isAbsoluteChatPath,
  nativeChatTextAttachmentParts
} from '../../../../../shared/native-chat/attachments/native-chat-text-attachment-references'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { SentPrompt } from './prompt-history-storage'

async function readPaste(path: string): Promise<string | null> {
  if (isBrowserAttachmentFileToken(path)) {
    return (await readBrowserAttachmentFile(path)?.text()) ?? null
  }
  const read = await readRuntimeFileBytes(
    { target: { kind: 'local' }, filePath: path, access: userNamedFileAccess() },
    AGENT_SESSION_ATTACHMENT_MAX_BYTES
  )
  return read.kind === 'ok' ? new TextDecoder().decode(read.bytes) : null
}

/** The text of a prompt's long pastes; one that cannot be read keeps only its file. */
export async function readPastedTexts(
  files: NonNullable<NativeChatComposerDraft['pastedTextFiles']>
): Promise<Record<string, string>> {
  const texts = await Promise.all(
    Object.entries(files).map(async ([id, path]): Promise<[string, string][]> => {
      const text = await readPaste(path).catch(() => null)
      return text === null ? [] : [[id, text]]
    })
  )
  return Object.fromEntries(texts.flat())
}

/** Two boxes can take the same prompt at once, and a paste being saved is known by its id alone. */
export function withNewPasteIds(prompt: SentPrompt): SentPrompt {
  const { draft, pastedTexts = {} } = prompt
  if (Object.keys(pastedTexts).length === 0) {
    return prompt
  }
  const ids = Object.keys(pastedTexts).map((id) => [id, createNonSecureContextUuid()] as const)
  const renamed = (text: string): string =>
    ids.reduce((now, [id, next]) => now.replaceAll(id, next), text)
  return {
    ...prompt,
    draft: {
      ...draft,
      text: renamed(draft.text),
      // The document names its pastes too, and only counts while it matches the text.
      ...(draft.document ? { document: JSON.parse(renamed(JSON.stringify(draft.document))) } : {})
    },
    pastedTexts: Object.fromEntries(ids.map(([id, next]) => [next, pastedTexts[id]]))
  }
}

/** Shows each paste as saving, as when it was first pasted, until its text has a file again.
 *  `show` puts the draft in the box in between. */
export function restorePastedTexts(
  scopeKey: string,
  pastedTexts: Readonly<Record<string, string>>,
  show: () => void
): void {
  const pastes = Object.entries(pastedTexts)
  for (const [id, text] of pastes) {
    nativeChatPastedTextOperations.set(id, { scopeKey, text })
  }
  show()
  for (const [id, text] of pastes) {
    void window.api.ui.savePastedTextAsFile({ text }).then(
      (path) => {
        if (settleNativeChatPastedText(id, path)) {
          stageNativeChatDraftFile(scopeKey, path)
        }
      },
      // The box then marks the paste as not saved.
      () => settleNativeChatPastedText(id)
    )
  }
}

/** The prompt as plain text, pastes written out; blank when it was images alone. */
export function sentPromptText({ draft, pastedTexts = {} }: SentPrompt): string {
  const written = Object.entries(pastedTexts).reduce(
    (text, [id, paste]) => text.replaceAll(nativeChatPastedTextToken(id), () => paste),
    replaceImageReferences(draft.text, () => '')
  )
  return projectNativeChatPastedText(written, draft.pastedTextFiles).trim()
}

function attachmentName(path: string, t: Translate): string {
  if (isNativeChatPastedImagePath(path)) {
    return t('components.native-chat.composer.pastedImageLabel', 'Pasted image')
  }
  return isNativeChatPastedTextPath(path) ? nativeChatPastedTextLabel(t) : basename(path)
}

/** A prompt's own words, else the name of what is attached to it; blank for neither. */
export function sentPromptTitle(
  { text, images }: Pick<NativeChatComposerDraft, 'text' | 'images'>,
  t: Translate
): string {
  const parts = replaceImageReferences(text, () => '').split(NATIVE_CHAT_PASTED_TEXT_TOKEN)
  const written = parts.filter((_, index) => index % 2 === 0).join('')
  const pasted = parts.length > 1
  const textParts = nativeChatTextAttachmentParts(written, true, isAbsoluteChatPath)
  const paths = textParts.flatMap((part) => (part.path ? [part.path] : []))
  const words = textParts
    .map((part) => (part.path ? '' : part.text))
    .join('')
    .trim()
  const [file] = [...paths, ...images.map((image) => image.path || image.unavailableName)]
  return words || (file ? attachmentName(file, t) : pasted ? nativeChatPastedTextLabel(t) : '')
}
