import React, { useCallback, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { Copy, Check } from 'lucide-react'
import MermaidBlock from '../../diagrams/MermaidBlock'
import { useMermaidDiagramExpand } from '../../diagrams/use-mermaid-diagram-expand'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { useTranslate } from '@/i18n/use-translate'
import { toCodeClipboardText } from '@/lib/clipboard/clipboard-line-endings'
import { findCodeBlockLanguage, getCodeBlockLanguages } from './rich-markdown-code-block-languages'
import { TextTooltip } from '@/components/ui/tooltip'
import { useClipboardCopyFeedbackState } from '@/hooks/clipboard/use-clipboard-copy-feedback-state'

export function RichMarkdownCodeBlock({
  node,
  updateAttributes
}: NodeViewProps): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  const language = (node.attrs.language as string) || ''
  const { copied, setCopyButtonRef, showCopied } = useClipboardCopyFeedbackState()
  // ProseMirror mounts every node view; defer full language options so large documents avoid per-block DOM cost on each keystroke.
  const [languageListMounted, setLanguageListMounted] = useState(false)
  const isDark = useDocumentDarkTheme()
  const expandMermaidDiagram = useMermaidDiagramExpand()

  const isMermaid = language === 'mermaid'

  const mountLanguageList = useCallback(() => {
    if (languageListMounted) {
      return
    }
    // Populate before the native popup’s default action; React’s normal flush would arrive too late.
    flushSync(() => setLanguageListMounted(true))
  }, [languageListMounted])

  const onChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      updateAttributes({ language: e.target.value })
    },
    [updateAttributes]
  )

  const handleCopy = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      void window.api.ui
        .writeClipboardText(toCodeClipboardText(node.textContent))
        .then(showCopied)
        .catch(() => {
          // Clipboard permission failures must not disrupt editing.
        })
    },
    [node, showCopied]
  )

  return (
    <NodeViewWrapper className="rich-markdown-code-block-wrapper">
      <select
        className="rich-markdown-code-block-lang"
        contentEditable={false}
        value={language}
        onChange={onChange}
        onMouseDown={mountLanguageList}
        onFocus={mountLanguageList}
      >
        {languageListMounted ? (
          getCodeBlockLanguages().map((lang) => (
            <option key={lang.value} value={lang.value}>
              {lang.label}
            </option>
          ))
        ) : (
          // Closed selects need only their selected option until the user requests the list.
          <option value={language}>{findCodeBlockLanguage(language)?.label ?? language}</option>
        )}
        {/* Preserve document languages absent from the built-in list. */}
        {languageListMounted && language && !findCodeBlockLanguage(language) ? (
          <option key={language} value={language}>
            {language}
          </option>
        ) : null}
      </select>
      <TextTooltip text={t('auto.components.editor.RichMarkdownCodeBlock.c72beafc0f', 'Copy code')}>
        <button
          ref={setCopyButtonRef}
          type="button"
          className="code-block-copy-btn"
          contentEditable={false}
          onClick={handleCopy}
          aria-label={t('auto.components.editor.RichMarkdownCodeBlock.c72beafc0f', 'Copy code')}
        >
          {copied ? (
            <>
              <Check size={14} />
              <span className="code-block-copy-label">
                {t('auto.components.editor.RichMarkdownCodeBlock.232d9ed853', 'Copied')}
              </span>
            </>
          ) : (
            <Copy size={14} />
          )}
        </button>
      </TextTooltip>
      <NodeViewContent<'pre'> as="pre" />
      {/* Keep Mermaid source editable; the diagram below is read-only output. */}
      {isMermaid && node.textContent.trim() && (
        <div contentEditable={false} className="mermaid-preview">
          <MermaidBlock
            content={node.textContent.trim()}
            isDark={isDark}
            onExpand={expandMermaidDiagram}
          />
        </div>
      )}
    </NodeViewWrapper>
  )
}
